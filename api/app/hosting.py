import os
from secrets import compare_digest

from starlette.datastructures import Headers
from starlette.responses import JSONResponse


def configure_hosting(app):
    token = os.getenv("RECALLDESK_API_TOKEN")
    hosted = os.getenv("RECALLDESK_REQUIRE_AUTH") == "1"
    if hosted and not os.getenv("DATABASE_URL"):
        raise RuntimeError("Hosted RecallDesk needs a persistent DATABASE_URL")
    mode = os.getenv("RECALLDESK_AUTH_MODE", "reviewer")
    if mode == "firebase":
        from app.authentication import configure_firebase

        configure_firebase(app)
        return
    if mode != "reviewer":
        raise RuntimeError("Unknown RECALLDESK_AUTH_MODE")
    if hosted and (token is None or len(token) < 32):
        raise RuntimeError("Hosted RecallDesk needs a RECALLDESK_API_TOKEN of at least 32 characters")
    if token:
        app.add_middleware(BearerAuthentication, token=token)


class BearerAuthentication:
    def __init__(self, app, token):
        self.app = app
        self.expected = token.encode()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or (
            scope["path"] == "/healthz" and scope["method"] == "GET"
        ):
            await self.app(scope, receive, send)
            return

        authorization = Headers(scope=scope).get("authorization", "")
        scheme, _, credential = authorization.partition(" ")
        if scheme.lower() == "bearer" and compare_digest(
            credential.encode(), self.expected
        ):
            await self.app(scope, receive, send)
            return

        response = JSONResponse(
            {"detail": "Authentication required"},
            status_code=401,
            headers={"WWW-Authenticate": "Bearer", "Cache-Control": "no-store"},
        )
        await response(scope, receive, send)
