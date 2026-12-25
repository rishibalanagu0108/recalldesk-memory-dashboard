#!/usr/bin/env bash
set -euo pipefail

readonly registry=573631992893.dkr.ecr.ap-southeast-1.amazonaws.com
readonly repository="$registry/recalldesk-api"
readonly container=recalldesk-api
readonly backup=recalldesk-api-rollback
readonly env_file=/home/ubuntu/recalldesk-secrets/backend.env
readonly health_url=http://127.0.0.1:8765/healthz

tag=${1:-}
if [[ ! "$tag" =~ ^[0-9a-f]{40}-[0-9]+-[0-9]+$ ]]; then
    echo 'Invalid deployment image tag.' >&2
    exit 1
fi
readonly image="$repository:$tag"

# Prevent overlapping deployments from replacing the same container.
exec 9>/run/lock/recalldesk-deploy.lock
flock -w 60 9

healthy() {
    curl --fail --silent --max-time 5 "$health_url" >/dev/null
}

wait_for_health() {
    for attempt in {1..30}; do
        if healthy; then
            return 0
        fi
        sleep 2
    done
    return 1
}

exists() {
    docker container inspect "$1" >/dev/null 2>&1
}

firebase_required() {
    grep -qx 'RECALLDESK_AUTH_MODE=firebase' "$env_file"
}

firebase_container() {
    docker container inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$1" |
        grep -qx 'RECALLDESK_AUTH_MODE=firebase'
}

restore_backup() {
    # Once the environment requires personal accounts, an old shared-token
    # container must never be restarted. Leave the service offline for repair.
    local candidate="$container"
    if exists "$backup"; then candidate="$backup"; fi
    if firebase_required && ! firebase_container "$candidate"; then
        if exists "$container"; then docker stop "$container" >/dev/null || true; fi
        echo 'Rollback requires a Firebase-mode container; service remains offline.' >&2
        return 1
    fi
    if exists "$backup"; then
        if exists "$container"; then
            docker rm -f "$container" || return 1
        fi
        docker rename "$backup" "$container" || return 1
    fi
    if exists "$container"; then
        docker start "$container" || return 1
        wait_for_health
    else
        return 1
    fi
}

# Refuse recovery or deployment if the authorization configuration is missing.
if [[ ! -s "$env_file" ]]; then
    echo 'Deployment configuration is missing.' >&2
    exit 1
fi
if exists "$container" && firebase_container "$container" && ! firebase_required; then
    echo 'Cannot deploy reviewer mode over a Firebase-mode container.' >&2
    exit 1
fi

# Recover from an interrupted earlier deployment before replacing anything.
if exists "$backup"; then
    if exists "$container" && healthy; then
        docker rm "$backup"
    else
        restore_backup
    fi
fi

if ! exists "$container" || ! healthy || [[ ! -s "$env_file" ]]; then
    echo 'Pre-deployment health or configuration check failed.' >&2
    exit 1
fi

# Keep the short-lived registry credentials in a temporary Docker config.
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
rollback_needed=0

cleanup() {
    local status=$?
    trap - EXIT
    if (( rollback_needed )); then
        echo 'Deployment failed; restoring the previous container.' >&2
        if restore_backup; then
            echo 'Previous container restored and healthy.'
        else
            echo 'Previous container could not be restored.' >&2
        fi
    fi
    rm -rf -- "$DOCKER_CONFIG"
    exit "$status"
}
trap cleanup EXIT

/snap/bin/aws ecr get-login-password --region ap-southeast-1 |
    docker login --username AWS --password-stdin "$registry"
docker pull --platform linux/arm64 "$image"

if [[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image") != linux/arm64 ]]; then
    echo 'The image does not match this EC2 instance architecture.' >&2
    exit 1
fi

if [[ $(docker container inspect --format '{{.Image}}' "$container") == $(docker image inspect --format '{{.Id}}' "$image") ]]; then
    echo "Image $image is already deployed and healthy."
    exit 0
fi

rollback_needed=1
docker rename "$container" "$backup"
docker stop --time 20 "$backup"

docker run -d \
    --name "$container" \
    --restart unless-stopped \
    --env-file "$env_file" \
    --publish 127.0.0.1:8765:8765 \
    --log-opt max-size=10m \
    --log-opt max-file=3 \
    "$image"

if ! wait_for_health; then
    echo 'The new backend did not pass its health check.' >&2
    exit 1
fi

rollback_needed=0
docker rm "$backup"
echo "Deployed $image successfully; backend health check passed."
