# The fetch image: a minimal base with Bun and the fetcher bundled into one file. Build it into impd
# from the repo root, as docs/runbooks/imp-isolation-tests.md describes. impd refuses
# a FROM that names its image with a variable, so each FROM writes out the Bun version in
# .bun-version.

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS build
WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun build guests/fetch/src/main.ts --target bun --outfile /out/fetch.js

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
COPY --from=build /out/fetch.js /app/fetch.js
USER bun
ENTRYPOINT ["/usr/local/bin/bun", "/app/fetch.js"]
