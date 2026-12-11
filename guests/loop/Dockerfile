# The loop image: Bun and the loop guest's bundle, which holds the provider package, and nothing of
# the workspace and no agent CLI. The guest sends each model request it gets over framed stdin to the
# model API, and writes each answer to framed stdout. Build it from the repository root:
#   docker build -f guests/loop/Dockerfile -t nixie-loop .
#
#   /app/loop/main.js        the guest's bundle
#
# impd refuses a FROM that names its image with a variable, so each FROM writes out its version, and
# the Bun version equals .bun-version.

FROM oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d AS build
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile --production --filter @heynixie/loop \
  && bun guests/loop/src/write-guest-bundle.ts --out /out/loop

FROM oven/bun:1.4.4-slim@sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4
COPY --from=build /out/loop /app/loop

RUN useradd --create-home --home-dir /home/nixie --shell /usr/sbin/nologin nixie
USER nixie
WORKDIR /home/nixie
ENV HOME=/home/nixie
CMD ["bun", "--no-install", "--no-env-file", "/app/loop/main.js"]
