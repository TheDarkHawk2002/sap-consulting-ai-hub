FROM node:22-alpine

WORKDIR /app

RUN addgroup -g 1000 appgroup && adduser -u 1000 -G appgroup -D appuser

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY --chown=appuser:appgroup db ./db
COPY --chown=appuser:appgroup srv ./srv
COPY --chown=appuser:appgroup app ./app
RUN chown appuser:appgroup /app

USER appuser

EXPOSE 4004

HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD wget -qO- http://localhost:4004/health || exit 1

CMD ["npx", "cds-serve"]
