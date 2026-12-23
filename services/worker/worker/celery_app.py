"""Celery entry point: celery -A worker.celery_app worker -Q stemlysis"""
from .tasks import celery_app, process_job_task  # noqa: F401

if celery_app is None:
    raise RuntimeError("Celery is not installed. Install services/worker/requirements.txt")
