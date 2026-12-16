# The nixie image: Bun on a slim base and the standard distribution bundled into one file with bun
# build. It holds no node_modules, no tests and no importer, and runs as a non-root user on a
# read-only root filesystem, with /data its one writable mount, a tmpfs at /tmp for SQLite's temp
# files, and the root key mounted as a file.
# Build it from the repository root:
#   docker build -f distributions/nixie/Dockerfile -t nixie .

FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /repo

COPY . .

# the release build exits 1 when a test, a test helper or a testbed reaches the bundle; the web
# client's styles come from Panda's codegen, which the install skips with its scripts
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun distributions/nixie/src/release/run-release-build.ts /out/app \
  && cd packages/web \
  && bun x panda codegen --silent \
  && bun x vite build --outDir /out/app/web --emptyOutDir --logLevel error

FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643
COPY --from=build /out/app/ /app/

# nixie on the PATH runs a command by its name, so a deployment's scripts call nixie install and
# never name a file in /app
RUN printf '#!/bin/sh\nexec bun /app/main.js "$@"\n' > /usr/local/bin/nixie \
  && chmod 0755 /usr/local/bin/nixie
RUN groupadd --gid 10001 nixie \
  && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin nixie \
  && mkdir /data \
  && chown 10001:10001 /data
USER 10001:10001
WORKDIR /app
VOLUME /data

# a named volume takes /data's owner from the image, so the store is the nixie user's; the root key
# is a file the deployment mounts read-only, never an env value
ENV NIXIE_DATA_PATH=/data/nixie.db
ENV NIXIE_ROOT_KEY_PATH=/run/secrets/nixie-root-key
# the web client nixie serves once the deployment sets NIXIE_OWNER_TOKEN_PATH; unset, it runs headless
ENV NIXIE_WEB_DIR=/app/web

ENTRYPOINT ["bun", "/app/main.js"]
CMD ["start"]
