"""Start the real API with a disposable database and fake external AI, for browsers."""

import os
import tempfile
from pathlib import Path

import uvicorn

from tests.support import install_memory_service


def main():
    with tempfile.TemporaryDirectory(prefix="recalldesk-browser-") as directory:
        os.environ.update({
            "DATABASE_URL": "sqlite:///" + (Path(directory) / "browser.db").as_posix(),
            "RECALLDESK_USER_ID": "test-reviewer",
            "RECALLDESK_API_TOKEN": "test-token-only-for-local-tests-123456",
            "RECALLDESK_REQUIRE_AUTH": "1",
            "RECALLDESK_VECTOR_STORE": "qdrant",
            "OPENAI_API_KEY": "test-key",
            "LLM_PROVIDER": "openai",
            "EMBEDDER_PROVIDER": "openai",
            "MEM0_TELEMETRY": "false",
        })
        from main import app
        from app.database import engine

        install_memory_service(setattr)
        try:
            uvicorn.run(app, host="127.0.0.1", port=18765)
        finally:
            engine.dispose()


if __name__ == "__main__":
    main()
