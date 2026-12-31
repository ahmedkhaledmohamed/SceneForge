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
# Isolated preview only. Never merge this deployment wrapper into main.
CMD ["sh","-c","test \"${VERCEL_ENV:-}\" = preview && test -n \"${VERCEL_URL:-}\" || { echo \"Economy pilot requires an isolated Vercel preview\"; exit 1; }; export SCENEFORGE_PRIVATE_BETA=1 SCENEFORGE_CLOUD=1 SCENEFORGE_WAN_ECONOMY=1 SCENEFORGE_BETA_USD=1 SCENEFORGE_ECONOMY_PROVIDER_MONTHLY_USD=10; unset SCENEFORGE_BETA_MONTHLY_USD; export SCENEFORGE_BASE_URL=\"https://${VERCEL_URL}\" SCENEFORGE_BETA_MEDIA_ROUTES=\"wan-2.2-5b-economy@wavespeed-ai/wan-2.2/i2v-5b-720p/720p#1 seedance-mini-720p@bytedance/seedance-2.0-mini/image-to-video/720p#1\"; exec python -m uvicorn sceneforge.economy_pilot_preview:create_pilot_app --factory --host 0.0.0.0 --port \"$PORT\""]
