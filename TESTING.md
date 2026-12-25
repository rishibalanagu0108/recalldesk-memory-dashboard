# RecallDesk testing handoff

The test suite protects the existing private-reviewer deployment and provides regression coverage before the multi-user authentication and API key milestone.

## Release gate

```mermaid
flowchart TD
    Change[Pull request or push to main] --> SQLite[Pytest with SQLite]
    Change --> Postgres[Pytest with PostgreSQL + pgvector]
    Change --> Browser[Playwright with production Next.js build]
    Browser --> Proxy[Real dashboard authorization and API proxy]
    Proxy --> TestAPI[Real FastAPI and disposable database]
    SQLite --> Gate{All checks pass?}
    Postgres --> Gate
    TestAPI --> Gate
    Gate -->|No| Block[Fail CI and upload diagnostics]
    Gate -->|Yes| Main{Backend change on main?}
    Main -->|Yes| ARM[Build ARM64 image and test inside it]
    ARM -->|Pass| ECR[Publish tested image to ECR]
    ECR --> SSM[Deploy via SSM]
    SSM --> Health{EC2 health check}
    Health -->|Pass| Ready[Deployment succeeds]
    Health -->|Fail| Restore[Restore previous container]
```

## Feature coverage

| Feature | Automated assertions | Test file |
| --- | --- | --- |
| Dashboard sign-in | Anonymous and wrong credentials rejected, valid credentials reach backend | `ui/e2e/dashboard.spec.ts` |
| Backend bearer token | Missing, wrong and wrong-scheme tokens rejected, public health remains available | `api/tests/test_integration.py` |
| Dashboard proxy | Authenticated request forwarded, cross-origin mutation denied | Browser |
| Firebase identity | Verified session exchange, email verification, revocation, idempotent profiles, legacy account protection and closed legacy and provider-management routes | `api/tests/test_firebase_auth.py`, `ui/e2e/firebase-auth.spec.ts` |
| Tenant isolation | Two verified accounts, spoofed user IDs, foreign memory and app IDs, bulk actions, vector payload ownership, personal settings and backup tampering | `api/tests/test_tenant_isolation.py` |
| Personal dashboard | Browser signup, verification and reset screens with simulated Firebase web SDK responses, two account sign-ins, memory and preference separation, full agent key lifecycle, sign-out | `ui/e2e/firebase-auth.spec.ts` |
| Release safeguards | Full agent-to-dashboard workflow, owner rate limits, backup vector restore, retryable deletion, offline erasure | `api/tests/test_release_workflow.py` |
| Dashboard creation and edit | Save and edit in browser, visible entry and updated stats, persisted on reload | Browser |
| Memory data | Create, detail, update visible through MCP, delete, persisted status history and vector removal | Integration |
| Search and filters | Case-insensitive search, sorting, pagination, categories, user-scoped results and archived memories | Integration and browser |
| Lifecycle | Pause, resume, archive, delete and history | Integration |
| Connected apps | Counts, inactive app blocks access and creation, browse apps in UI | Integration and browser |
| Statistics | Memory count, app count, immediate creation refresh | Integration and browser |
| Access controls and audit | Allow/deny, paused memories excluded, MCP access logs, user-scoped deletion | Integration |
| Settings | Load, persist custom instructions, reset, dashboard navigation | Integration and browser |
| Backup | ZIP and gzip content, restore original memory, reject malformed archive | Integration |
| Agent key lifecycle and MCP | Owner-bound issuance, digest-only persistence, one-time secrets, rotation, expiry, revocation, paused agents, individual tool scopes, foreign vector rejection, and concurrent request isolation | `api/tests/test_agent_keys.py` |
| MCP protocol | Initialization, tool discovery, schemas, invalid requests, request context and route registration | `api/tests/test_mcp_server.py` |
| MCP memory tools | Add, search, list, delete by ID and delete all, dashboard-visible changes and permissions | Integration |
| Hosted AI configuration | Gemini models, 768-dimensional embeddings and database configuration | `api/tests/test_vector_storage.py` |
| Real vector search | Ranking, user-payload filtering and deletion using actual pgvector and fixed vectors | Vector storage |
| Provider failure | Unavailable client returns 503, failed vector writes return 502, unsuccessful creation leaves zero memories and unsuccessful edit preserves the previous value | Integration |
| Release | Required test jobs, exact ARM64 image tested before ECR publication, existing EC2 health-check rollback | `.github/workflows/backend-ci.yml` |

The integration, browser and vector storage files above refer to the full paths in their first table entries. Full assertions are the source of truth for automated coverage.

## Why these tests are dependable

- Integration tests exercise the real FastAPI application, middleware, SQLAlchemy queries and MCP tools. They check response bodies and persisted records as well as HTTP status codes.
- The inherited MCP suite retains its 21 cases. Three route checks now inspect generated OpenAPI because recent FastAPI releases changed the internal route representation.
- Every backend integration case starts with a fresh schema. The database is a temporary SQLite file by default, or a designated local `recalldesk_test` PostgreSQL database. Tests never derive the test database from the production `DATABASE_URL`.
- Browser tests use real HTTP, the authenticated proxy and a temporary backend. They wait for observable conditions using Playwright's assertions. The suite has one worker and zero automatic retries, with traces and screenshots retained for failures.
- Backend CI uploads JUnit results and a line coverage report for each database configuration. Coverage highlights unexercised code, while behavioral assertions determine pass or fail.
- AI calls and categorization use deterministic stand-ins. The real pgvector case uses fixed numeric vectors with known ranking, and includes a matching vector belonging to a different user.
- Python dependencies are locked in `api/requirements.lock`. Both CI and Docker install that lock. Frontend dependencies use the existing frozen pnpm lockfile. Recompile the Python lock after intentional dependency changes using `uv pip compile --universal --python-version 3.12 api/requirements.txt --output-file api/requirements.lock --no-annotate`.
- No production memory data, cloud credentials, live model calls or paid external services are required in CI.

## Scope of assurance and follow-up

These tests verify existing application behavior and the production database/vector adapter contract. Live Gemini fact-extraction and embedding quality require a separate model evaluation with curated examples. Hosted smoke testing and EC2 rollback exercises remain operational checks. The present shared token and shared dashboard user are reviewed as the existing product contract. Individual authentication, real tenant isolation across every REST route, key ownership, revocation and concurrency are requirements for the multi-user milestone.

## Regressions found during this work

- Three inherited route-registration cases failed against the installed FastAPI version because of an internal routing representation change. They now assert the public OpenAPI paths and methods.
- A simulated unavailable memory service previously returned HTTP 200. The creation route now returns HTTP 503 when initialization fails and HTTP 502 when the vector write fails.
- Editing a memory changed the dashboard record while MCP continued returning the previous vector payload. The edit route now updates Mem0 before saving the relational content, and a failed provider edit returns an error while preserving the previous record.

## Initial verification results

| Suite | Result | Line coverage |
| --- | --- | --- |
| Backend on SQLite | 36 passed, 1 PostgreSQL-only case skipped | 71% |
| Backend on PostgreSQL + pgvector | 37 passed | 71% |
| Playwright on the production Next.js build | 2 passed | Not measured |

The backend runs reported existing Pydantic deprecation warnings and a FastAPI duplicate OpenAPI operation ID warning. These were non-failing. The GitHub workflow YAML and deployment job dependencies were checked locally. Its first run on the GitHub ARM64 runner and AWS deployment remain to be verified after the changes are published.

## Run locally

Use Python 3.12 and Node.js 22 or later. From the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r api/requirements.lock
Push-Location api
..\.venv\Scripts\python -m pytest -q
Pop-Location
```

To exercise PostgreSQL and real pgvector, start a designated disposable container. Run `pg_isready` until it confirms connections are accepted before executing pytest.

```powershell
docker run --rm -d --name recalldesk-test-postgres -e POSTGRES_USER=recalldesk_test -e POSTGRES_PASSWORD=local-test-password -e POSTGRES_DB=recalldesk_test -p 127.0.0.1:15432:5432 pgvector/pgvector:pg16
docker exec recalldesk-test-postgres pg_isready -U recalldesk_test -d recalldesk_test
$env:RECALLDESK_TEST_DATABASE_URL = 'postgresql://recalldesk_test:local-test-password@127.0.0.1:15432/recalldesk_test'
Push-Location api
..\.venv\Scripts\python -m pytest -q
Pop-Location
Remove-Item Env:RECALLDESK_TEST_DATABASE_URL
docker stop recalldesk-test-postgres
```

Run the browser suite using its own loopback servers on ports 13000 and 18765. The default suite tests private reviewer mode. To exercise Firebase mode with a deterministic external identity stand-in, set `RECALLDESK_E2E_AUTH_MODE=firebase` before running the same command. CI runs both modes.

```powershell
$env:RECALLDESK_TEST_PYTHON = (Resolve-Path .venv/Scripts/python.exe).Path
Push-Location ui
corepack pnpm install --frozen-lockfile
corepack pnpm exec playwright install chromium
corepack pnpm test:e2e
Pop-Location
```

## CI handoff

Backend and browser checks run on pull requests and pushes to `main` or `codex/**` branches under `api/` or `ui/`. AWS deployment requires successful checks and runs only for backend/workflow changes on `main` or manual runs on `main`. The exact ARM64 container that passes its test run is published. Production AWS authentication occurs afterward. The existing rollback remains in place.

Vercel deploys independently. GitHub branch protection and Vercel deployment policies live outside this workflow. For an enforced frontend release gate, make the CI checks required on `main` and configure Vercel to deploy the protected production branch.


## MU-07 isolated staging rehearsal

`api/scripts/mu07_staging_smoke.py` is the repeatable smoke against the dedicated `recalldesk_mu07` database on the Neon `testing` branch and the `recalldesk-development` Firebase project. Set `DATABASE_URL` to that database's direct connection URI, `RECALLDESK_AUTH_MODE=firebase`, `FIREBASE_PROJECT_ID=recalldesk-development`, the server-only Admin credential, `RECALLDESK_FIREBASE_WEB_API_KEY`, a test dashboard origin and `RECALLDESK_VECTOR_STORE=pgvector`. Use the hosted Gemini model configuration to select 768-dimensional vectors. Run `python -m scripts.mu07_staging_smoke` from `api/`. The script uses deterministic embeddings and categorization and makes no live model calls. It retains only the synthetic legacy migration fixture after cleanup.

CI additionally builds and tests the deployable ARM64 image on the integration branch, with no registry or EC2 deployment. The Firebase action-code smoke verifies actual verification and password reset tokens; email delivery itself is an outstanding authorized-inbox check before public launch.
