# Builds the site (Vite) and serves the static files with nginx on port 8080 inside the container.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Vite inlines VITE_* values into the bundle at BUILD time, so changing them needs a rebuild
# (docker compose up -d --build). Public settings only; there is no secret in this site.
# Empty VITE_DINO_ORIGIN = DINO sign-in is off.
ARG VITE_DINO_ORIGIN=
ARG VITE_DINO_CLIENT_ID=db-sim
ARG VITE_DINO_AUDIENCE=db-sim
ENV VITE_DINO_ORIGIN=$VITE_DINO_ORIGIN VITE_DINO_CLIENT_ID=$VITE_DINO_CLIENT_ID VITE_DINO_AUDIENCE=$VITE_DINO_AUDIENCE
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
