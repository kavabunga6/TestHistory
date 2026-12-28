FROM node:24-alpine AS deps
WORKDIR /app
COPY . .
RUN npm ci

FROM deps AS build
RUN npm run build --workspace=@testhistory/web

FROM nginx:1.27-alpine AS runtime
ENV TESTHISTORY_API_UPSTREAM=http://api:8080
ENV TESTHISTORY_PROXY_BODY_LIMIT=16m
COPY apps/web/nginx.conf.template /etc/nginx/templates/default.conf.template
# Keep the default upstream usable when a read-only container cannot render templates.
RUN envsubst '$TESTHISTORY_API_UPSTREAM $TESTHISTORY_PROXY_BODY_LIMIT' \
  < /etc/nginx/templates/default.conf.template > /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1/
