# Host RecallDesk

Deploy the Next.js dashboard to Vercel and the FastAPI/MCP service to a Docker host. Use a dedicated demo database and synthetic memories. The dashboard uses separate reviewer credentials and forwards requests to the backend with a server-side token. MCP clients connect directly to the backend over HTTPS with that token.

## Backend and storage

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

On Railway, use `/api` for the service root. Use private service references for PostgreSQL and Qdrant, and create a Railway volume for Qdrant. [Dockerfiles](https://docs.railway.com/builds/dockerfiles) · [Volumes](https://docs.railway.com/volumes) · [Health checks](https://docs.railway.com/deployments/healthchecks)

## Dashboard on Vercel

Import this GitHub repository and select `ui` as the root directory. Use the Next.js preset. Configure the following environment variables before deploying. [Vercel environment variables](https://vercel.com/docs/environment-variables)

| Variable | Value |
| --- | --- |
| RECALLDESK_HOSTED | 1 |
| RECALLDESK_DASHBOARD_CREDENTIALS | A reviewer username and a strong password joined by a colon, using ASCII characters |
| RECALLDESK_BACKEND_ORIGIN | The API service’s HTTPS origin with no path |
| RECALLDESK_API_TOKEN | The same token as the API service, saved as a server-only secret |
| NEXT_PUBLIC_API_URL | /backend |
| NEXT_PUBLIC_MCP_ORIGIN | The API service’s public HTTPS origin |
| NEXT_PUBLIC_USER_ID | portfolio-demo |

The live dashboard prompts for reviewer credentials. Share those credentials separately with the intended reviewer. The API token is for service-to-service access and MCP clients.

## Verify before sharing the live URL

1. Confirm the API health endpoint responds successfully and anonymous API and MCP requests return 401.
2. Open the Vercel URL in a private browser session. Sign in, add a synthetic memory, and verify that it survives refreshing the dashboard and redeploying the backend.
3. Connect an MCP client using Streamable HTTP at `/mcp/openmemory/http/portfolio-demo` and the bearer token. Verify that the client can list and search memories saved via the dashboard.
