# Optional container recipe for preview deployment (sandbox/synthetic demo only)
FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
COPY data/input ./data/input
COPY data/synthetic ./data/synthetic
COPY data/working ./data/working
COPY scripts ./scripts

ENV NODE_ENV=preview-sandbox
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

USER node
CMD ["node", "src/server.js"]
