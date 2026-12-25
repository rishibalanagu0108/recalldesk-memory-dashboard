# RecallDesk multi-user platform

**Status:** Approved implementation skeleton. Firebase Authentication selected to support the existing Vercel domain. Genesis adoption has begun on a development branch.

## 1. Objective

Developers can create an individual account, manage their own memories, register an AI agent, issue a personal API key, connect that agent to RecallDesk over MCP, and revoke its access when needed.

The first release supports personal accounts and their connected agents. Organizations, billing, team sharing and an OAuth authorization server for third-party MCP clients are separate future milestones.

## 2. Current baseline

Genesis read-only discovery found the existing Next.js and FastAPI repository on `main` at commit `a0d5691`. GitHub Actions, PostgreSQL/pgvector tests, browser tests, ARM64 image publication and EC2 deployment have passed. Vercel hosts the frontend.

| Existing component | Required evolution |
| --- | --- |
| `ui/lib/dashboard-auth.ts` and `ui/middleware.ts` | Individual sign-in and protected dashboard sessions |
| `ui/app/backend/api/v1/[...path]/route.ts` | Forward the authenticated user's session token to the backend |
| `api/app/hosting.py` | Verify dashboard sessions and independently scoped agent credentials |
| `api/app/models.py` | Reuse existing `User`, `App` and `Memory` ownership; add external identity and API keys |
| `api/app/routers/` | Derive identity from authentication and enforce ownership on every affected resource |
| `api/app/mcp_server.py` | Derive user and agent identity from the validated API key |
| `api/app/routers/config.py` and `api/app/utils/memory.py` | Keep provider credentials and shared model configuration private; isolate user preferences |
| `api/alembic/` and `api/main.py` | Establish a verified migration baseline for the deployed schema |
| `api/tests/` and `ui/e2e/` | Extend existing regression coverage to multi-user authentication and tenant isolation |

Current gaps include caller-supplied user IDs, app and memory lookups by ID without ownership predicates, a global settings record, and MCP routes that can create users based on path parameters. These must be addressed before public signup is enabled.

## 3. Target architecture

```mermaid
flowchart TD
    Person[Developer] --> Dashboard[Next.js dashboard]
    Dashboard <-->|Sign-in and verification| Firebase[Firebase Authentication]
    Dashboard -->|User session cookie via server proxy| API[FastAPI]
    API <-->|Verify identity and sessions| Firebase
    Agent[Developer's AI agent] -->|Bearer API key over HTTPS| MCP[MCP endpoint]
    MCP --> API
    API --> Identity[Verified user and agent identity]
    Identity --> Authorization[Ownership and scope checks]
    Authorization --> DB[(Neon PostgreSQL)]
    Authorization --> Engine[Mem0 memory engine]
    Engine --> Vectors[(pgvector: user-scoped embeddings)]
    Engine --> Gemini[Gemini]
```

| Decision | Proposed approach |
| --- | --- |
| Human identity | Firebase Authentication email/password registration, email verification, login and password recovery through the Firebase web SDK |
| Dashboard sessions | Exchange a recent verified Firebase ID token for a secure HTTP-only session cookie. FastAPI verifies the session cookie with the Firebase Admin SDK, checks email verification and revocation, and derives the identity from the verified subject. Mutations retain same-origin protection. |
| Agent identity | RecallDesk generates a high-entropy API key associated with one owner and one existing registered agent |
| Database | Reuse Neon PostgreSQL, SQLAlchemy and Alembic |
| Vector isolation | Server-derived stable per-user namespace in Mem0 filters, plus relational ownership validation before exposing results or mutating vectors |
| Deployment | Existing Vercel and EC2 infrastructure, with an isolated staging environment for the authentication cutover |

The API-key MCP integration targets clients and agent frameworks that support custom bearer headers. Full OAuth-based MCP discovery and authorization would require an additional design and compatibility phase.

## 4. Minimal data model

```mermaid
erDiagram
    USER ||--o{ APP : owns
    USER ||--o{ MEMORY : owns
    APP ||--o{ API_KEY : identifies
    APP ||--o{ MEMORY : creates
    MEMORY ||--o{ MEMORY_ACCESS_LOG : records
    USER ||--o| USER_PREFERENCES : configures
```

- `users` — retain internal UUID and stable memory namespace; uniquely associate a verified identity issuer and subject. Existing demo identity remains separate unless explicitly assigned through a verified migration decision.
- `apps` — existing owned application records become registered agent identities. All requests resolve agent ownership on the server.
- `api_keys` — ID, registered app, display name, secret digest, permissions, creation time, optional expiration, last-used time and revocation time. Ownership is derived through the registered app. Generate at least 256 bits of randomness, show the secret once, and store its digest. The public key ID enables lookup and constant-time verification. Never log or return stored secrets.
- `user_preferences` — optional individual custom memory instructions; introduce this only when the feature needs a separate record. Platform credentials, provider endpoints and vector configuration stay platform-managed.

## 5. User journey and API surface

1. Register or sign in, then provision an internal user idempotently from the verified identity.
2. Open a personal dashboard with isolated memory statistics, memory list and agents.
3. Register an agent and issue a named key with explicit permissions.
4. Copy the key once and configure the agent to call the MCP endpoint.
5. Save or search memories using the agent, then inspect changes and access logs on the dashboard.
6. Revoke or rotate the key and confirm subsequent requests are rejected.

| Proposed endpoint | Authorization |
| --- | --- |
| `GET /api/v1/me` | Dashboard session; provision or return own profile |
| Existing memories, apps, statistics and backup routes | Dashboard session with resource ownership checked for every operation |
| `POST /api/v1/apps` | Dashboard session; register an owned agent |
| `GET /api/v1/api-keys` | Dashboard session; list key metadata only |
| `POST /api/v1/api-keys` | Dashboard session; issue a scoped key for an owned agent |
| `DELETE /api/v1/api-keys/{key_id}` | Dashboard session; revoke own key |
| `POST /mcp/http` | Agent API key; identity comes from the key, permissions come from its scopes |

The key scope model starts with memory read and write permissions. Deletion, especially delete-all, requires an explicit destructive permission. Scope checks apply to every tool invocation. Dashboard management and key issuance require a human session. Legacy MCP routes and shared credentials must be retired or explicitly restricted to the private demo before public access.

## 6. Implementation work packages

| ID | Work package | Independent completion gate | Relevant skill or workflow |
| --- | --- | --- | --- |
| MU-01 | Discover and approve specification; confirm identity provider, migration and demo-account treatment | Reviewable spec, ownership inventory, confirmed decisions | Genesis, Ponytail full |
| MU-02 | Establish Alembic baseline; add identity and agent-key schema, constraints and indexes | Migration and data-preservation tests on fresh and existing PostgreSQL schemas | Genesis, backend/auth guidance |
| MU-03 | Implement verified identity, user provisioning, Firebase session authentication and dashboard API proxy | Valid/invalid/expired/revoked session and idempotent provisioning tests; signed-out requests rejected | Genesis, backend/auth guidance |
| MU-04 | Enforce tenant isolation across memories, apps, stats, categories, logs, related results, backup and settings | Two-user authorization tests for list/detail/create/update/delete/bulk/import/export; no foreign vector access | Genesis, Python integration tests |
| MU-05 | Add scoped API keys, agent binding, rotation and revocation; secure MCP transport and tools | Key issuance/read-only metadata, scope, revocation, paused app, spoofing and cross-user MCP tests | Genesis, backend/auth guidance |
| MU-06 | Implement sign-in, signup, personal dashboard, agent registration and key management screens | Playwright tests for two distinct accounts and the full key lifecycle | Genesis, Playwright, existing component library |
| MU-07 | Verify complete agent-to-dashboard workflow and release safeguards | Full CI passes, agent writes/searches, cross-account attempts fail, migration and staging smoke tests pass | Genesis, agents-sdk for an integration example if needed, CI/CD |
| MU-08 | Perform controlled production cutover and monitored launch | Backup and migration verification, credential retirement, public smoke check, independent review and explicit deployment approval | Genesis, existing EC2/Vercel pipeline |

```mermaid
flowchart LR
    A[MU-01 Spec] --> B[MU-02 Database]
    B --> C[MU-03 Identity]
    C --> D[MU-04 Tenant isolation]
    D --> E[MU-05 Agent keys and MCP]
    E --> F[MU-06 Dashboard]
    F --> G[MU-07 Verification]
    G --> H[MU-08 Cutover]
```

Each package receives its specific file scope, executable proof and review gate in Genesis. `codex/multi-user-auth` is the integration branch. Push tested substage commits there, using dedicated task branches when a separate review is useful. Keep `main` on the current private-reviewer release until the complete multi-user feature and staging checks have passed, then merge the integrated feature in one controlled release.

### MU-02 migration handoff

The identity columns and API key table are additive, and the migration preserves existing users without linking them to a new identity provider. It supports installation from a fresh Alembic history and upgrades from the checked-in legacy revision. Read-only production inspection confirmed an unversioned legacy database with matching tables and columns. The backend now validates the legacy schema, stamps the verified baseline, and runs Alembic before serving requests. PostgreSQL uses a transaction-scoped advisory lock to serialize migrations. The old private-reviewer backend remains compatible with the additive schema if the deployment rolls back. GitHub Actions passed the SQLite, PostgreSQL/pgvector and browser checks for MU-02 at `b173ab5`; deployment was skipped. The next verification stage rehearses the migration against an isolated Neon `testing` branch before continuing on the integration branch.

### MU-03 identity handoff

`RECALLDESK_AUTH_MODE=reviewer` remains the default private demo mode. The new `firebase` mode requires a Firebase project ID, server-only Admin credentials and an exact dashboard origin. It accepts recently authenticated, email-verified Firebase ID tokens at the session exchange endpoint, issues a Secure HttpOnly session cookie, verifies revocation, and provisions an account by its verified issuer and subject. It refuses to link a legacy account based on matching email. Until MU-04 adds ownership authorization, Firebase mode permits only health, session exchange, profile and logout routes. The Firebase-mode dashboard proxy forwards only the intended session cookie or exchange token. Actual login, registration and password recovery screens are part of MU-06.

### MU-04 tenant isolation handoff

Firebase dashboard resource requests now resolve the owner from a verified session and require the configured origin for mutations. The legacy user ID fields remain accepted for reviewer compatibility. Memory and app lookups, bulk operations, statistics, categories, logs and related memories apply owner checks. Vector mutations require a matching user namespace as well as relational ownership. Backup imports remap foreign IDs and ignore unmapped history or vector records. Personal instructions use per-user records in the existing configuration table and are passed to memory creation per request. Provider configuration remains available only in reviewer mode. MCP access in Firebase mode remains gated until MU-05.

### MU-05 agent access handoff

A verified dashboard session can register an agent with `POST /api/v1/apps/`, issue a named key with `POST /api/v1/api-keys/`, list metadata, revoke with `DELETE /api/v1/api-keys/{key_id}`, or rotate with `POST /api/v1/api-keys/{key_id}/rotate`. Key creation and rotation return the new secret once. Expiry accepts a future timezone-aware timestamp. The existing schema stores a SHA-256 digest of the high-entropy credential and tracks last use and revocation. Rotation retires the previous key atomically.

Agents connect to `/mcp/http` with `Authorization: Bearer <secret>` using the stateless Streamable HTTP transport. The key resolves an existing owner and agent, and both the transport and individual tools verify the active credential. Read, write, targeted deletion and bulk deletion have independent permissions. Memory listing and search apply relational and vector namespace checks. Inference is disabled when an agent lacks permission to read its owner's existing memory context. Legacy identity-bearing MCP paths remain available in reviewer mode. The Firebase dashboard has no access to platform provider configuration; API key management is protected by dashboard sessions and same-origin mutation checks.

### MU-06 dashboard and Firebase development handoff

The Firebase personal-account dashboard provides signup, email verification, login, password reset, profile-aware navigation and logout. Personal memory instructions stay separate from shared provider credentials. The agent keys screen registers agents, issues scoped keys with optional expiry, displays newly issued secrets once, and rotates or revokes credentials. Personal requests use the dashboard proxy and the verified user's profile. The existing reviewer dashboard remains available on its private release.

The existing Firebase development project `recalldesk-development` has an active web app and email/password sign-in. Public web configuration is stored in an ignored local UI environment file, and a development Admin service account credential is held outside the repository in the user's private configuration directory. Live development Firebase verification successfully signed in two disposable email-verified users, exchanged their sessions, returned separate internal profiles and logged them out, then deleted both users. The Firebase Admin verifier permits up to five seconds of clock skew after the development smoke test identified a three-second clock difference. Real email delivery and the coordinated staging and production cutover remain MU-07 and MU-08 responsibilities.

### MU-07 release verification handoff

The release suite covers the complete agent-to-dashboard flow, cross-account access, permission and revocation boundaries, rate limits shared across an owner's keys, partial deletion retries, backup vector restoration and offline personal-account erasure. The backend uses bounded in-process request budgets and a private process-local Mem0 history cache in personal mode. The deployment script refuses a reviewer-mode rollback after Firebase cutover. Integration CI builds and tests the deployable ARM64 image without publishing it.

The existing Neon `testing` branch contains a dedicated synthetic `recalldesk_mu07` database. The reproducible staging smoke uses real development Firebase identity, real PostgreSQL migrations and pgvector storage, deterministic synthetic embeddings and categorization. It preserves a legacy demo fixture, exercises two distinct accounts, memory writes/search/edits and backup restoration, revocation and tenant-specific deletion, then removes the disposable personal accounts. Real Firebase email verification and password-reset action codes were also exercised using a disposable account. Actual email delivery to an authorized inbox, production Firebase setup, live Gemini provider quality and the coordinated production cutover remain release checks. See HOSTING.md for the rate limits, removal procedure, retention and secure rollback checklist.

## 7. Release acceptance criteria

| ID | Observable outcome |
| --- | --- |
| AC-01 | Alice and Bob register independently and receive separate profiles and empty personal dashboards. |
| AC-02 | Alice cannot read, modify or delete Bob's memories, apps, logs, backups, categories derived from his data or settings, even with known record IDs. |
| AC-03 | Neither a forged user ID nor an MCP URL can override the verified session or key identity. |
| AC-04 | A key issued for Alice's agent can invoke only its authorized MCP tools; Bob's data stays inaccessible. |
| AC-05 | Revoked and expired keys are rejected on subsequent requests. Secrets are returned only at creation and are absent from API listings and logs. |
| AC-06 | A saved memory appears in the owning dashboard and is retrieved by a permitted agent through list and semantic search. Edits and lifecycle changes are reflected consistently. |
| AC-07 | Tests cover backup import tampering, batch operations, shared configuration, invalid credentials and concurrent request identity isolation. |
| AC-08 | Existing demo data survives the migration, inactive legacy credentials cannot bypass access controls, and regression tests pass on SQLite, PostgreSQL/pgvector, Chromium and the deployable image. |
| AC-09 | Public signup remains disabled until resource authorization, rate limits, account deletion/data removal workflow, and credential handling have passed security review. |

## 8. Cutover approach

Use `codex/multi-user-auth` and an isolated Neon `testing` branch with synthetic data. Keep automated CI on disposable databases while using the Neon branch for production-like migration and integration rehearsals. Verify schema history first, take a verified production backup before migration, and apply the additive schema changes before the authenticated backend starts. Exercise the new flows in staging with distinct users. At the final release, merge the complete feature once and cut over frontend and backend together, retire the shared production bearer token and Basic Auth before enabling public signup, and retain an intentional private demo pathway only if explicitly approved. A rollback after public accounts exist must preserve their isolation; use a secure maintenance mode or compatible secured release rather than reopening the legacy shared-token service.

## 9. Decisions and external prerequisites

- Firebase Authentication selected for personal user accounts on the existing Vercel domain.
- Confirm the demo account stays private or is deliberately attached to an administrator's verified account.
- Confirm an API-key-first MCP release for bearer-header-compatible clients, with OAuth client discovery deferred.
- Confirm individual accounts only for the first release, with documented rate limits, retention and account deletion behavior.

### External prerequisites

- Firebase project and web app registration for development/staging and distinct test users. The Firebase project configuration and server-only Admin credentials belong in environment configuration. Use separate production and development identities.
- Add the existing `recalldesk-memory-dashboard.vercel.app` domain to Firebase's authorized domains, and enable email/password authentication. Verify account emails and test password recovery before public release.
- A dedicated staging database or isolated Neon branch for migration and tenant-isolation verification. The existing PostgreSQL and pgvector tooling can be reused.
- Existing AWS, Vercel and GitHub connections remain sufficient for the release workflow. RecallDesk will issue its own agent keys using its backend and database.

## 10. Genesis handoff

Genesis has completed read-only discovery and adopted the repository on `codex/multi-user-auth`. Register bounded work packages and their executable gates as implementation progresses. Security-sensitive changes require independent review before release. Ponytail is active at full intensity to reuse the existing stack and avoid unnecessary services or abstractions.

## References

- [Firebase authorized domains](https://firebase.google.com/docs/auth/faq-and-troubleshooting)
- [Firebase ID token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Firebase server-side session cookies](https://firebase.google.com/docs/auth/admin/manage-cookies)
- [Firebase authentication limits](https://firebase.google.com/docs/auth/limits)
- [OWASP API Security: object authorization](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/)
- [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization)
