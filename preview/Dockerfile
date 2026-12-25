# The preview image: a test build of nixie that runs the server from source, so the test sandbox
# runs each guest from the workspace beside it. It holds the whole workspace and its node_modules,
# and is never a release image. Build it from the repository root:
#   docker build -f preview/Dockerfile -t nixie-preview .

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8
WORKDIR /app
COPY . .
# bun run models downloads the memory encoder's pinned model files and checks each one. The cache
# mount keeps the downloaded packages on the builder, so a later build downloads none of them again
RUN --mount=type=cache,target=/root/.bun/install/cache \
  bun install --frozen-lockfile --ignore-scripts \
  && (cd apps/web && bun src/start-device-preview-build.ts /app/apps/server/src/part) \
  && bun run models \
  && groupadd --gid 10001 nixie \
  && useradd --uid 10001 --gid 10001 --create-home --home-dir /home/nixie --shell /usr/sbin/nologin nixie \
  && mkdir -p /data /var/lib/nixie-preview \
  && chown nixie:nixie /data /var/lib/nixie-preview
USER 10001:10001
VOLUME ["/data", "/var/lib/nixie-preview"]
EXPOSE 8080
ENTRYPOINT ["/app/preview/run-preview.sh"]
CMD ["serve"]
