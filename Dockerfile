FROM node:22-slim

WORKDIR /app

RUN groupadd -g 1001 appgroup && useradd -u 1001 -g appgroup -m appuser

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY --chown=appuser:appgroup db ./db
COPY --chown=appuser:appgroup srv ./srv
COPY --chown=appuser:appgroup app ./app
COPY --chown=appuser:appgroup docs/diagrams ./docs/diagrams
RUN chown appuser:appgroup /app

USER appuser

EXPOSE 4004

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4004/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "cds-serve"]
