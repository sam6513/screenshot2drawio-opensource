FROM node:22-bookworm-slim AS frontend
WORKDIR /web
COPY web/package*.json ./
RUN npm ci --ignore-scripts
COPY web/ ./
RUN npm run build

FROM node:22-bookworm-slim AS layout
WORKDIR /layout
COPY backend/package*.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DATA_DIR=/data
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --disable-pip-version-check --no-cache-dir -r requirements.txt \
    && mkdir /data && chown 10001:10001 /data
COPY --from=layout /usr/local/bin/node /usr/local/bin/node
COPY --from=layout /layout/node_modules /app/backend/node_modules
COPY backend/*.py backend/*.txt backend/*.cjs backend/
COPY --from=frontend /web/dist/ web/dist/
USER 10001:10001
EXPOSE 8080
CMD ["python","-m","uvicorn","backend.app:app","--host","0.0.0.0","--port","8080","--no-access-log"]
