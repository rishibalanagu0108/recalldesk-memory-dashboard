# Host RecallDesk

Deploy the Next.js dashboard to Vercel and the FastAPI/MCP service to AWS EC2 using Docker. Use a dedicated demo database and synthetic memories. The dashboard uses separate reviewer credentials and forwards requests to the backend with a server-side token. MCP clients connect directly to the backend over HTTPS with that token.

## Hosted architecture

| Component | Configuration |
| --- | --- |
| Dashboard | [Vercel production deployment](https://recalldesk-memory-dashboard.vercel.app/) |
| Backend | Amazon EC2 `t4g.small`, Ubuntu 24.04 LTS, ARM64, 20 GiB gp3 in `ap-southeast-1` (Singapore) |
| HTTPS | [DuckDNS backend domain](https://recalldesk-api.duckdns.org/healthz) with Caddy |
| Container registry | Private Amazon ECR repository `recalldesk-api`, immutable tags, Singapore |
| Deployment | GitHub Actions and AWS Systems Manager Run Command |
| Database and vector index | Neon PostgreSQL with pgvector |
| Memory models | Gemini 3.5 Flash-Lite and Gemini Embedding 2, 768-dimensional vectors |

AWS compute, storage, public IP and registry usage are billed according to the account's applicable pricing and credits. Neon and Gemini provider quotas apply. [AWS Free Tier](https://aws.amazon.com/free/) · [ECR pricing](https://aws.amazon.com/ecr/pricing/) · [Neon pricing](https://neon.com/pricing) · [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing)

## Initial EC2 backend setup

1. Create a dedicated Neon PostgreSQL project. Use its direct connection URL with TLS as `DATABASE_URL`. PostgreSQL stores the app records and pgvector index. [pgvector on Neon](https://neon.com/docs/extensions/pgvector)
2. Launch the ARM64 Ubuntu EC2 instance and configure its security group to allow SSH (port 22) from the administrator's IP address and public HTTP/HTTPS (ports 80 and 443). Install [Docker Engine](https://docs.docker.com/engine/install/ubuntu/) and [Caddy](https://caddyserver.com/docs/install).
3. On EC2, clone the repository and create `/home/ubuntu/recalldesk-secrets/backend.env` with the environment variables below. Set permissions to `700` on the directory and `600` on the environment file. Keep the credentials outside the Docker build context and Git.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Neon direct PostgreSQL connection URI with TLS, without surrounding quotes |
| `GOOGLE_API_KEY` | Google AI Studio API key |
| `RECALLDESK_API_TOKEN` | Random secret of at least 32 characters |
| `RECALLDESK_VECTOR_STORE` | `pgvector` |
| `RECALLDESK_REQUIRE_AUTH` | `1` |
| `RECALLDESK_USER_ID` | `portfolio-demo` |
| `LLM_PROVIDER` | `gemini` |
| `LLM_MODEL` | `gemini-3.5-flash-lite` |
| `EMBEDDER_PROVIDER` | `gemini` |
| `EMBEDDER_MODEL` | `gemini-embedding-2` |

Build and start the initial container from the repository root.

```bash
sudo docker build -t recalldesk-api:1.0 ./api
sudo docker run -d \
  --name recalldesk-api \
  --restart unless-stopped \
  --env-file /home/ubuntu/recalldesk-secrets/backend.env \
  -p 127.0.0.1:8765:8765 \
  recalldesk-api:1.0

curl --fail http://127.0.0.1:8765/healthz
```

The backend listens on EC2's loopback interface. Point the `recalldesk-api.duckdns.org` record to the EC2 public IPv4 address. Update that record if the instance's public IP changes after a stop and start.

Set `/etc/caddy/Caddyfile` to the following configuration.

```caddyfile
recalldesk-api.duckdns.org {
    reverse_proxy 127.0.0.1:8765
}
```

Validate and reload Caddy, then test the public endpoint.

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl --fail https://recalldesk-api.duckdns.org/healthz
```

Caddy automatically obtains and renews the HTTPS certificate. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)

## Amazon ECR and AWS deployment permissions

Create a private ECR repository named `recalldesk-api` in Singapore with immutable image tags and AES-256 encryption. Configure the following IAM identities for the deployment pipeline.

| IAM identity | Access |
| --- | --- |
| `recalldesk-github-actions` | GitHub OIDC trust scoped to the RecallDesk repository's `main` branch, permission to publish images to the ECR repository, and permission to invoke the RecallDesk SSM document on the selected EC2 instance and read command results |
| `recalldesk-ec2-role` | EC2 service trust, `AmazonSSMManagedInstanceCore`, and the `RecallDeskECRPull` inline policy for authentication and image pulls from the RecallDesk ECR repository |

The trust provider is `token.actions.githubusercontent.com` with audience `sts.amazonaws.com`. GitHub Actions assumes its role through OIDC using the `AWS_ROLE_ARN` GitHub repository variable. Attach the EC2 role's instance profile to the running instance. [GitHub OIDC for AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws) · [EC2 instance profiles](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_switch-role-ec2_instance-profiles.html)

Install the AWS CLI on EC2 and confirm that the SSM Agent is running. The instance must appear as **Online** in Systems Manager in the Singapore region.

```bash
sudo snap install aws-cli --classic
sudo snap start amazon-ssm-agent
```

Install the [deployment script](deploy/ec2/deploy.sh) on EC2 from the repository root as a root-owned executable.

```bash
sudo install -o root -g root -m 0755 deploy/ec2/deploy.sh /usr/local/sbin/recalldesk-deploy
```

From an authenticated administrator's terminal at the repository root, create the dedicated SSM document and attach its scoped permissions to the GitHub Actions role.

```bash
aws ssm create-document \
  --region ap-southeast-1 \
  --name RecallDeskDeployBackend \
  --document-type Command \
  --document-format JSON \
  --target-type /AWS::EC2::Instance \
  --content file://deploy/ec2/ssm-document.json

aws iam put-role-policy \
  --role-name recalldesk-github-actions \
  --policy-name RecallDeskSSMDeploy \
  --policy-document file://deploy/ec2/github-deploy-policy.json
```

The checked-in workflow, deployment script and IAM policy target the existing RecallDesk AWS account, ECR repository and EC2 instance. Adjust those resource identifiers when provisioning a different environment.

## Automated backend CI/CD

The [Backend CI/CD workflow](.github/workflows/backend-ci.yml) runs backend and browser tests on pull requests and main-branch changes to `api/**`, `ui/**` or the workflow. It publishes and deploys only for backend or workflow changes on `main`, or manual runs on `main`. See [TESTING.md](TESTING.md) for coverage and local commands.

```mermaid
flowchart TD
    Push[Push backend code to main] --> Checkout[Checkout repository]
    Checkout --> Checks[Backend and browser test jobs]
    Checks --> Build[Build and test ARM64 image]
    Build --> OIDC[Assume GitHub Actions IAM role]
    OIDC --> ECR[Push tested immutable image tag to ECR]
    ECR --> SSM[Trigger dedicated SSM deployment command]
    SSM --> Pull[EC2 authenticates and pulls image]
    Pull --> Replace[Replace backend container]
    Replace --> Check{Health endpoint responds}
    Check -->|Yes| Success[Deployment succeeds]
    Check -->|No| Restore[Restore previous container and fail workflow]
```

The workflow uses the `ubuntu-24.04-arm` runner and tags each image with the Git commit SHA, GitHub run ID and run attempt. This keeps image tags unique with ECR tag immutability enabled.

The SSM document accepts only a valid workflow image tag. The deployment script fetches temporary ECR credentials through the EC2 role, pulls the ARM64 image, preserves the previous container during deployment, and checks `/healthz` before removing the old container. The workflow waits for the SSM command result and fails if the deployment is unsuccessful. A lock and workflow concurrency group serialize deployments.

The backend environment file is reused on every deployment. When modifying the deployment script or SSM document, update the installed EC2 script or active SSM document as part of the change.

## Backend and storage on another Docker host

1. Create a PostgreSQL database and a Qdrant service. Make both reachable over the host’s private network. For Qdrant, use image `qdrant/qdrant:v1.17.0`, persist `/qdrant/storage`, and keep port 6333 private.
2. Deploy the Dockerfile from the repository’s `api` directory. The Docker service reads the platform’s `PORT` variable and defaults to 8765. Set the health check to `/healthz` and enable an HTTPS domain for the API.
3. Set the API environment variables in the hosting dashboard.

| Variable | Value |
| --- | --- |
| DATABASE_URL | Private PostgreSQL connection URI |
| QDRANT_HOST | Qdrant's private DNS hostname |
| QDRANT_PORT | 6333 |
| RECALLDESK_USER_ID | portfolio-demo |
| OPENAI_API_KEY | A key configured in the API host’s secret store |
| RECALLDESK_REQUIRE_AUTH | 1 |
| RECALLDESK_API_TOKEN | A random secret of at least 32 characters |

## Dashboard on Vercel

Import this GitHub repository and select `ui` as the root directory. Use the Next.js preset. Configure the following environment variables before deploying. [Vercel environment variables](https://vercel.com/docs/environment-variables)

| Variable | Value |
| --- | --- |
| RECALLDESK_HOSTED | 1 |
| RECALLDESK_DASHBOARD_CREDENTIALS | A reviewer username and a strong password joined by a colon, using ASCII characters |
| RECALLDESK_BACKEND_ORIGIN | `https://recalldesk-api.duckdns.org` |
| RECALLDESK_API_TOKEN | The same token as the API service, saved as a server-only secret |
| NEXT_PUBLIC_API_URL | /backend |
| NEXT_PUBLIC_MCP_ORIGIN | `https://recalldesk-api.duckdns.org` |
| NEXT_PUBLIC_USER_ID | portfolio-demo |

The live dashboard prompts for reviewer credentials. Share those credentials separately with the intended reviewer. Store the dashboard credentials and API token as sensitive production environment variables. The API token is for service-to-service access and MCP clients. Redeploy Vercel after changing its environment variables.

## Verify before sharing the live URL

1. Confirm the API health endpoint responds successfully and anonymous API and MCP requests return 401.
2. Open the Vercel URL in a private browser session. Sign in, add a synthetic memory, and verify that it survives refreshing the dashboard and redeploying the backend.
3. Connect an MCP client using Streamable HTTP at `/mcp/openmemory/http/portfolio-demo` and the bearer token. Verify that the client can list and search memories saved via the dashboard.
4. Check the latest [GitHub Actions run](https://github.com/rishibalanagu0108/recalldesk-memory-dashboard/actions). Verify that its image tag is present in ECR and that the SSM deployment step succeeded.
5. On EC2, run `sudo docker ps` and confirm the running `recalldesk-api` container uses that same ECR image tag. Check `https://recalldesk-api.duckdns.org/healthz` again after deployment.


## Personal-account release safeguards

Firebase mode uses the existing EC2 and Vercel services. Keep production in reviewer mode until the coordinated MU-08 cutover is approved. The development Firebase project and the isolated Neon `testing` branch are used for synthetic rehearsals only.

The single-process backend applies fixed one-minute request budgets for Firebase mode. Limits are 600 requests per source address, 120 dashboard requests per verified identity, 120 MCP requests per owner across all of their keys, and 10 session exchanges per verified identity. The backend returns HTTP 429 with `Retry-After`. The address budget includes invalid credential attempts; Vercel proxy traffic can share an address. Counters reset when the process restarts. If the backend is scaled to multiple workers or instances, move the counters to a shared store before scaling public capacity. Firebase also enforces its own authentication quotas.

Personal-mode model and vector configuration comes from server environment settings. Mem0's conversation and change-history cache is process-local, in memory, so it is cleared by stopping the process. Durable memory records, per-user settings, access history and vectors remain in the database until removed. Provider credentials never belong in browser environment variables. The Firebase web SDK configuration is public app metadata; the Admin JSON is a server secret.

### Account removal procedure

1. A support operator verifies the requesting user's identity, internal UUID and Firebase project. Export the user's own backup first if requested. Confirm the user wants permanent removal of their active application data.
2. Put all API workers in maintenance mode and stop them so no in-flight agent or browser operation can recreate the account's data. Use the correct database and Firebase Admin credentials. For the current single EC2 container, stop it before starting an administrative container using the same image and environment settings.
3. Run `python manage_account.py --user-id <verified-internal-uuid> --confirm <verified-internal-uuid> --offline`. The command disables Firebase sign-in, revokes refresh tokens and keys, erases the verified vector and entity namespaces, deletes the Firebase identity and owned relational records, and preserves unrelated accounts. It rejects legacy demo identities. If removal fails, keep maintenance mode in place and retry after resolving the reported error. Revoked keys and disabled Firebase identity prevent access between attempts.
4. Verify the personal user, key rows, memories, settings and vector namespace are absent. Verify an unrelated account remains intact. Resume secured Firebase-mode service.
5. Record the completion date and review any separately retained exports, snapshots, provider logs or administrative backups containing the account's data. The current Neon project history retention is six hours. Existing snapshots and exported backups have their own retention; restrict access and expire or securely purge them according to the applicable deletion policy. A database restore after deletion must reapply completed erasures before service resumes. User-held exports remain under the user's control.

### Cutover and rollback checklist

- Confirm separate production Firebase identity configuration, email/password provider, exact dashboard origin and authorized Vercel domain. Verify delivery of verification and recovery emails to an explicitly authorized test inbox.
- Confirm the production database backup is readable and the migration target is correct. Verify the legacy demo row remains separate. Review any old shared provider settings; Firebase mode uses the environment configuration.
- Install the current `deploy/ec2/deploy.sh` before cutover. The script refuses a downgrade or rollback to a reviewer-mode container once Firebase mode is required. A failed secure rollback leaves the service offline until a compatible Firebase release is restored.
- Verify the production image and both browser modes against CI. Stage production credentials outside the repository; enable the Firebase backend and frontend together, and retire the shared API token and reviewer login before enabling public accounts. The production release still requires explicit MU-08 approval.
