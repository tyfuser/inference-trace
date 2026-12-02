FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY scripts ./scripts
COPY web ./web
COPY examples ./examples
COPY docs ./docs

RUN npm run build

ENV INFERENCE_TRACE_HOST=0.0.0.0
ENV INFERENCE_TRACE_PORT=4173

EXPOSE 4173

CMD ["node", "scripts/serve.mjs"]
