# The web image: the TanStack Start server and its built assets, with no secrets, database or
# credentials. Build it from the repository root:
#   docker build -f apps/web/Dockerfile -t nixie-web .

FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /repo
COPY . .
# the blob id of each source file the image is built from, before the install adds generated code,
# so the verify CLI's preview doctor can tell which commit a running web container serves
RUN bun preview/write-source-blobs.ts /repo > /repo/source-blobs.txt \
  && bun install --frozen-lockfile \
  && bun run --cwd apps/web build

# The server build bundles every dependency, so the runtime stage holds Bun, dist/ and the source
# list only.
FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643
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
