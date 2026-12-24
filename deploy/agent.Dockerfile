FROM python:3.12-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.9.26 /uv /usr/local/bin/uv
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpango-1.0-0 libpangoft2-1.0-0 fonts-crosextra-carlito poppler-utils ca-certificates \
    && rm -rf /var/lib/apt/lists/* && useradd --create-home worker
WORKDIR /srv
COPY apps/agent/pyproject.toml apps/agent/uv.lock ./
RUN uv sync --locked --no-dev --no-install-project && mkdir data && chown worker data
COPY apps/agent/main.py ./
COPY apps/agent/resume_agent resume_agent
USER worker
CMD ["/srv/.venv/bin/uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8011", "--workers", "1"]
