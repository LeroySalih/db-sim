# Builds the site (Vite) and serves the static files with nginx on port 8080 inside the container.
# A second target, `bff`, is the small sign-in server for AUTH_PROVIDER=ums (server/, Node 22, no npm packages).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Vite inlines VITE_* values into the bundle at BUILD time, so changing them needs a rebuild
# (docker compose up -d --build). Public settings only; there is no secret in this site.
# AUTH_PROVIDER: dino (default) or ums. With dino, an empty VITE_DINO_ORIGIN = sign-in is off.
ARG AUTH_PROVIDER=dino
ARG VITE_DINO_ORIGIN=
ARG VITE_DINO_CLIENT_ID=db-sim
ARG VITE_DINO_AUDIENCE=db-sim
ENV VITE_AUTH_PROVIDER=$AUTH_PROVIDER VITE_DINO_ORIGIN=$VITE_DINO_ORIGIN VITE_DINO_CLIENT_ID=$VITE_DINO_CLIENT_ID VITE_DINO_AUDIENCE=$VITE_DINO_AUDIENCE
RUN npm run build

# The sign-in server. Secrets come from the environment at run time, never from the image.
FROM node:22-alpine AS bff
WORKDIR /app
COPY server ./server
COPY src/auth/caps.ts ./src/auth/caps.ts
ENV NODE_ENV=production PORT=8090
USER node
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:8090/bff/healthz >/dev/null || exit 1
CMD ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "server/main.ts"]

FROM nginx:1.27-alpine AS web
# A template, filled in at start: /bff/ goes to ${BFF_UPSTREAM} (the live sign-in server by default;
# the preview and the release test set their own, so they never reach the live one).
COPY nginx.conf /etc/nginx/templates/default.conf.template
ENV BFF_UPSTREAM=db-sim-bff:8090
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
