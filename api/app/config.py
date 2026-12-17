import os

USER_ID = os.getenv("RECALLDESK_USER_ID") or os.getenv("USER", "default_user")
DEFAULT_APP_ID = "openmemory"
