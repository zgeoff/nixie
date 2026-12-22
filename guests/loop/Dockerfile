# The loop image: Bun and the loop guest's bundle, which holds the provider package, and nothing of
# the workspace and no agent CLI. The guest sends each model request it gets over framed stdin to the
# model API, and writes each answer to framed stdout. Build it from the repository root:
#   docker build -f guests/loop/Dockerfile -t nixie-loop .
#
#   /app/loop/main.js        the guest's bundle
#
# impd refuses a FROM that names its image with a variable, so each FROM writes out its version, and
# the Bun version equals .bun-version.

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile --production --filter @heynixie/loop \
  && bun guests/loop/src/write-guest-bundle.ts --out /out/loop

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
COPY --from=build /out/loop /app/loop

RUN useradd --create-home --home-dir /home/nixie --shell /usr/sbin/nologin nixie
USER nixie
WORKDIR /home/nixie
ENV HOME=/home/nixie
CMD ["bun", "--no-install", "--no-env-file", "/app/loop/main.js"]
