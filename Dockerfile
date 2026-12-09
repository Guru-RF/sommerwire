# Sommerwire MCP Cloud Run container image.
# Build from the repository root:
#   docker build --platform=linux/amd64 -t sommerwire-mcp:local .
#
# Service entry point and runtime contract:
#   node mcp/src/http.js
#   Requires explicit SOMMERWIRE_MCP_BIND=0.0.0.0 and
#   SOMMERWIRE_MCP_ACCESS=private-preview, public-edge, or public-native;
#   PORT is supplied by Cloud Run (defaults to 8080).

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app/mcp
COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=8080

WORKDIR /app

COPY --chown=root:root LICENSE ./LICENSE
COPY --chown=root:root index.html engine.js structgen.js hexgen.js efhwgen.js share.js topology.js ./
COPY --chown=root:root mcp/package.json mcp/package-lock.json ./mcp/
COPY --chown=root:root --from=deps /app/mcp/node_modules ./mcp/node_modules
COPY --chown=root:root mcp/src ./mcp/src
COPY --chown=root:root touchstone ./touchstone

RUN chmod -R a=rX /app

USER node
EXPOSE 8080
CMD ["node", "mcp/src/http.js"]
