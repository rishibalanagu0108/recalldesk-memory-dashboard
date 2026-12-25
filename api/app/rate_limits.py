"""Bounded request budgets for the single-process Firebase deployment."""

import math
import threading
import time

from fastapi import HTTPException


class RateLimits:
    # All keys expire at the same minute boundary, bounding retained state.
    def __init__(self, *, clock=time.monotonic, max_keys=20000):
        self.clock = clock
        self.max_keys = max_keys
        self.window = -1
        self.counts = {}
        self.lock = threading.Lock()
        self.limits = {"network": 600, "dashboard": 120, "agent": 120, "session": 10}

    def check(self, kind, identity):
        now = self.clock()
        window = int(now // 60)
        key = (kind, identity)
        with self.lock:
            if window != self.window:
                self.window = window
                self.counts.clear()
            count = self.counts.get(key, 0)
            if count >= self.limits[kind] or (key not in self.counts and len(self.counts) >= self.max_keys):
                raise HTTPException(429, "Request limit reached", headers={"Retry-After": str(max(1, math.ceil((window + 1) * 60 - now))), "Cache-Control": "no-store"})
            self.counts[key] = count + 1
