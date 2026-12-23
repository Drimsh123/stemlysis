# GPU note: for real inference use a CUDA base image on the GPU host
# and install demucs (see requirements.txt). This slim image runs the
# queue/retention code and fails jobs honestly if Demucs is absent.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY services/common /srv/common
COPY services/worker/requirements.txt /srv/requirements.txt
RUN pip install --no-cache-dir -r /srv/requirements.txt
COPY services/worker/worker /srv/worker
ENV PYTHONPATH=/srv/common:/srv
CMD ["celery", "-A", "worker.celery_app", "worker", "-Q", "stemlysis", "--loglevel=info"]
