# syntax=docker/dockerfile:1

# OpenDV ships as a static export: the application runs entirely in the
# browser, so the artefact is static files and a web server.
#
# Stage 1 builds the export with the committed lockfile.
# Stage 2 serves it with nginx as an unprivileged user.
#
# Both base images are pinned by digest, so the same Dockerfile produces the
# same image from the same inputs.

FROM node:24.22.3-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS build

WORKDIR /app

# Dependencies first: this layer is cached and only invalidated when the
# lockfile changes, not on every source edit.
COPY package.json package-lock.json ./

# npm ci installs the lockfile exactly. It never resolves a range, so the
# build cannot pick up a version that was not reviewed.
RUN npm ci --no-audit --no-fund

COPY . .

# The production build writes the static export to out/.
RUN npm run build

# The build artefacts only: the runtime image gets the export, not the
# toolchain, not the sources, not node_modules.
RUN cp -R out /app/export


FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e AS runtime

# The unprivileged image runs as uid 101 and listens on 8080, so the container
# needs no root and no extra capabilities.
COPY --from=build --chown=101:101 /app/export /usr/share/nginx/html

# The nginx configuration is written here rather than copied from a separate
# file, so the container image is built from the Dockerfile and the export
# alone.
#
# The security headers sit at the server level. An add_header directive inside
# a location block replaces the inherited set rather than adding to it, so the
# cache headers use the expires directive, which does not affect inheritance.
RUN <<'NGINX'
cat > /etc/nginx/conf.d/default.conf <<'CONF'
server {
    listen 8080;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;

    # The export uses trailingSlash: true, so every route is a directory with
    # its own index.html.
    location / {
        try_files $uri $uri/ $uri/index.html =404;
    }

    # The engine bundle is a JavaScript module, and a browser refuses to
    # import a module that is served with the wrong type. nginx does not
    # know the .mjs extension, so the type is given here rather than by
    # replacing the whole type table, which would change the type of every
    # other file as well.
    location ~* \.mjs$ {
        default_type application/javascript;
        try_files $uri =404;
    }

    # The web manifest is read by the browser to install the application.
    # nginx does not know the .webmanifest extension either, and a manifest
    # that is served with the wrong type is refused, which would leave the
    # application uninstallable.
    location ~* \.webmanifest$ {
        default_type application/manifest+json;
        try_files $uri =404;
    }

    # Fingerprinted assets are immutable and can be cached indefinitely.
    location /_next/static/ {
        expires 1y;
        try_files $uri =404;
    }

    # The HTML shell is never cached, so a new deployment is picked up on the
    # next request instead of after a cache expiry.
    location ~* \.html$ {
        expires -1;
        try_files $uri =404;
    }

    # The app holds the user's data in the page: no remote script, no
    # connection to a third-party host. The Next.js App Router emits inline
    # bootstrap scripts, so script-src needs 'unsafe-inline' unless the app
    # moves to a nonce-based policy, which a static export cannot supply
    # because there is no request to generate a per-request nonce.
    #
    # The policy is written down once, in src/lib/security/policy.txt, and
    # put in here where the placeholder is. The page carries the same
    # policy, and a policy that has drifted between the two is a policy
    # nobody can rely on.
    add_header Content-Security-Policy "__OPENDV_CSP__" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "no-referrer" always;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml application/wasm;
    gzip_min_length 1024;

    server_tokens off;
}
CONF
NGINX
# The policy is put in where the placeholder is. The policy holds no
# character that sed reads as a delimiter, so the pipe is safe here, and the
# placeholder is checked afterwards so that a policy that was not put in
# fails the build rather than serving a page with no policy at all.
COPY src/lib/security/policy.txt /etc/opendv/policy.txt
RUN CSP="$(cat /etc/opendv/policy.txt)" && \
    sed -i "s|__OPENDV_CSP__|$CSP|" /etc/nginx/conf.d/default.conf && \
    if grep -q "__OPENDV_CSP__" /etc/nginx/conf.d/default.conf; then \
      echo "The content security policy was not put in." >&2; \
      exit 1; \
    fi

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://127.0.0.1:8080/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
