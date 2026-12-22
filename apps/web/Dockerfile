# The web image: the TanStack Start server and its built assets, with no secrets, database or
# credentials. Build it from the repository root:
#   docker build -f apps/web/Dockerfile -t nixie-web .

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build
WORKDIR /repo
COPY . .
# the blob id of each source file the image is built from, before the install adds generated code,
# so the verify CLI's preview doctor can tell which commit a running web container serves
RUN bun preview/write-source-blobs.ts /repo > /repo/source-blobs.txt \
  && bun install --frozen-lockfile \
  && bun run --cwd apps/web build

# The server build bundles every dependency, so the runtime stage holds Bun, dist/ and the source
# list only.
FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
WORKDIR /app
ENV NODE_ENV=production \
  PORT=3000
COPY --from=build /repo/apps/web/dist ./dist
COPY --from=build /repo/source-blobs.txt ./source-blobs.txt
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s \
  CMD ["bun", "-e", "const live = await fetch(`http://127.0.0.1:${process.env.PORT}/health/live`); process.exit(live.ok ? 0 : 1);"]

# NIXIE_API_URL, the private URL of nixie's API, comes from the deployment.
CMD ["bun", "dist/server/server.js"]
