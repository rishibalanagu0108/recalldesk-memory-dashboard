# RecallDesk Memory Dashboard

A dashboard and MCP service for browsing and managing memories shared by connected assistants. RecallDesk lets reviewers add synthetic memories, browse them in the dashboard, and retrieve relevant memories through an authenticated MCP client.

[Live demo](https://recalldesk-memory-dashboard.vercel.app/) · Reviewer sign-in required

The Next.js dashboard lives in ui and the FastAPI/MCP service lives in api. Use synthetic memories in portfolio previews.

The hosted setup uses Vercel for the dashboard, Render Free for the FastAPI/MCP service, Neon Free for PostgreSQL and pgvector, and Gemini Free Tier for memory processing. See [HOSTING.md](HOSTING.md) for configuration and verification.

The demo exposes five authenticated MCP tools. The hosted smoke test saved a synthetic memory from the dashboard, confirmed it after refresh, and retrieved it through both MCP listing and semantic search.

## Run locally

1. Set OPENAI_API_KEY in your local environment and run `docker compose -f compose.local.yaml up --build -d` from this directory. The API listens on http://127.0.0.1:8765. SQLite and Qdrant data persist in Docker volumes.
2. In ui, set NEXT_PUBLIC_API_URL to http://127.0.0.1:8765 and NEXT_PUBLIC_USER_ID to portfolio-demo. Run `corepack pnpm install --frozen-lockfile`, then `corepack pnpm dev`.

## Upstream credit

This portfolio adaptation imports the [archived OpenMemory dashboard and MCP service](https://github.com/mem0ai/openmemory/tree/2df78cc48e5f688a771fee5b39899325accc2450/openmemory-archive) from Mem0. The archived project’s [license](LICENSE) and [documentation](UPSTREAM.md) are preserved. This repository starts with a source import so its commit history records changes made here. The original contributor history is in the linked upstream repository.

The adaptation updates the dashboard branding and dependency pins, adds localhost Compose configuration, and adds authentication, a dashboard API proxy, and PostgreSQL support for hosted deployments.
