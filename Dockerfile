FROM node:22-bookworm-slim AS studio
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
COPY site/ /build/site/
RUN npm run build

FROM python:3.12-slim AS package
WORKDIR /build
COPY pyproject.toml ./
COPY src/ src/
COPY --from=studio /build/src/sceneforge/web_dist/ src/sceneforge/web_dist/
RUN python -m pip wheel --no-cache-dir --no-deps --wheel-dir /wheels .

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=package /wheels/ /wheels/
RUN wheel=$(echo /wheels/*.whl) && python -m pip install --no-cache-dir "${wheel}[cloud]" && python -m pip check
ENV SCENEFORGE_HOME=/data \
    PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "exec python -m uvicorn sceneforge.server:create_container_app --factory --host 0.0.0.0 --port \"$PORT\""]
