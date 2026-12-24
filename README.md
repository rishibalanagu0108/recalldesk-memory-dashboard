# RecallDesk Memory Dashboard

A dashboard and MCP service for browsing and managing memories shared by connected assistants. RecallDesk lets reviewers add synthetic memories, browse them in the dashboard, and retrieve relevant memories through an authenticated MCP client.

[Live demo](https://recalldesk-memory-dashboard.vercel.app/) · Reviewer sign-in required · [Backend health](https://recalldesk-api.duckdns.org/healthz)

The Next.js dashboard lives in ui and the FastAPI/MCP service lives in api. Use synthetic memories in portfolio previews.

The hosted setup uses Vercel for the Next.js dashboard and AWS EC2 for the Dockerized FastAPI/MCP service. Caddy provides HTTPS for the DuckDNS backend hostname. Neon PostgreSQL stores app records and pgvector embeddings, and Google Gemini provides memory processing and embeddings.

```mermaid
flowchart LR
    Browser[Reviewer browser] --> Vercel["Vercel: Next.js dashboard"]
    MCP[MCP clients] --> Caddy
    Vercel -->|HTTPS| Caddy["DuckDNS + Caddy on EC2"]
    Caddy --> API["FastAPI + MCP container"]
    API --> Neon["Neon PostgreSQL + pgvector"]
    API --> Gemini["Google Gemini"]
```

## Backend CI/CD

The [GitHub Actions workflow](.github/workflows/backend-ci.yml) runs backend and browser tests and builds an ARM64 Docker image when backend code changes on `main`. After testing that image, it publishes an immutable tag to Amazon ECR and uses AWS Systems Manager to deploy it to EC2. The [deployment script](deploy/ec2/deploy.sh) checks the new container's health and restores the previous container if deployment fails.

```mermaid
flowchart LR
    GitHub[Push to main] --> Actions[GitHub Actions]
    Actions --> Checks[Backend and browser tests]
    Checks --> Image[Build and test ARM64 image]
    Image -->|Push tested image| ECR[Amazon ECR]
    Actions -->|Deploy image tag| SSM[AWS Systems Manager]
    SSM --> EC2[EC2]
    ECR -->|Pull image| EC2
    EC2 --> Health{Health check}
    Health -->|Pass| Ready[Deployment complete]
    Health -->|Fail| Rollback[Restore previous container]
```

GitHub Actions authenticates to AWS through OIDC, and EC2 uses its own IAM role to pull images. Vercel handles frontend deployments independently. See [HOSTING.md](HOSTING.md) for the infrastructure, environment variables and deployment verification.

The demo exposes five authenticated MCP tools. The hosted smoke test saved a synthetic memory from the dashboard, confirmed it after refresh, and retrieved it through both MCP listing and semantic search.

## Run locally

1. Set OPENAI_API_KEY in your local environment and run `docker compose -f compose.local.yaml up --build -d` from this directory. The API listens on http://127.0.0.1:8765. SQLite and Qdrant data persist in Docker volumes.
2. In ui, set NEXT_PUBLIC_API_URL to http://127.0.0.1:8765 and NEXT_PUBLIC_USER_ID to portfolio-demo. Run `corepack pnpm install --frozen-lockfile`, then `corepack pnpm dev`.

## Testing

For the test architecture, feature coverage, local execution commands and release gate, see [TESTING.md](TESTING.md).

## Upstream credit

This portfolio adaptation imports the [archived OpenMemory dashboard and MCP service](https://github.com/mem0ai/openmemory/tree/2df78cc48e5f688a771fee5b39899325accc2450/openmemory-archive) from Mem0. The archived project’s [license](LICENSE) and [documentation](UPSTREAM.md) are preserved. This repository starts with a source import so its commit history records changes made here. The original contributor history is in the linked upstream repository.

The adaptation updates the dashboard branding and dependency pins, adds localhost Compose configuration, and adds authentication, a dashboard API proxy, and PostgreSQL support for hosted deployments.
