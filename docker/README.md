# Docker images

Production images for Moonshot (CLI + web UI) and Process Checks.

## Moonshot (portal + API)

Builds the portal static export into the Python image and runs `moonshot-web` on port **8000**.

**Compose (recommended):**

```bash
cd /path/to/moonshot-cicd
docker compose -f docker/moonshot.docker-compose.yml up --build
```

Then open **http://localhost:8000**. Data persists in the named volume `moonshot-cicd-data-volume`.

**Optional OpenTelemetry traces (Jaeger):**

Tracing stays off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set. Optional env vars include `OTEL_SERVICE_NAME` (default `moonshot-core`), `OTEL_SDK_DISABLED`, `OTEL_RESOURCE_ATTRIBUTES`, and `OTEL_EXPORTER_OTLP_PROTOCOL` / headers. To run a local Jaeger collector with the web app:

```bash
docker compose -f docker/moonshot.docker-compose.yml \
  -f docker/moonshot.observability.docker-compose.yml up --build
```

Open the Jaeger UI at **http://localhost:16686**. Prompt and response text are omitted from spans unless `MS_OTEL_CAPTURE_CONTENT=true`.

**Manual build/run:**

```bash
cd /path/to/moonshot-cicd
docker build -f docker/moonshot.Dockerfile -t moonshot-cicd .
docker volume create moonshot-cicd-data-volume
docker run --rm \
  -p 8000:8000 \
  -v moonshot-cicd-data-volume:/var/lib/moonshot \
  -e MOONSHOT_DB_PATH=/var/lib/moonshot/moonshot.db \
  -e MOONSHOT_BENCHMARK_RESULTS_DIR=/var/lib/moonshot/results \
  -e MOONSHOT_API_NO_RELOAD=1 \
  moonshot-cicd moonshot-web
```

## Process Checks

Streamlit app image. Build from the `process_check_app` directory:

```bash
cd /path/to/moonshot-cicd
docker build -f docker/process-check-app.Dockerfile -t process-check-app process_check_app
docker run --rm -p 8501:8501 process-check-app
```

Open **http://localhost:8501**.

## E2E tests

Playwright system tests run on the host (not via Docker):

```bash
./scripts/run-e2e-tests.sh
```

## Related files

| File | Role |
|------|------|
| [`moonshot.Dockerfile`](moonshot.Dockerfile) | Moonshot CLI + static portal |
| [`moonshot.docker-compose.yml`](moonshot.docker-compose.yml) | Local Moonshot web with persistent volume |
| [`moonshot.observability.docker-compose.yml`](moonshot.observability.docker-compose.yml) | Optional Jaeger overlay for OTLP traces |
| [`process-check-app.Dockerfile`](process-check-app.Dockerfile) | Process Checks Streamlit image |
| [`../scripts/run-e2e-tests.sh`](../scripts/run-e2e-tests.sh) | Host-native Playwright E2E |
