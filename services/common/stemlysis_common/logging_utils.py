"""Structured JSON logging to stdout. Never log secrets or audio data."""
from __future__ import annotations

import json
import logging
import sys


def get_logger(name: str) -> logging.Logger:
    logger = logging.getLogger(name)
    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(logging.Formatter("%(message)s"))
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
        logger.propagate = False
    return logger


def log_event(logger: logging.Logger, event: str, **fields: object) -> None:
    safe = {k: v for k, v in fields.items() if "secret" not in k.lower() and "token" not in k.lower()}
    logger.info(json.dumps({"event": event, **safe}, default=str))
