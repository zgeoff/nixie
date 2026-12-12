# The loop image: Bun and the loop guest's bundle, which holds the provider package, and nothing of
# the workspace and no agent CLI. The guest sends each model request it gets over framed stdin to the
# model API, and writes each answer to framed stdout. Build it from the repository root:
#   docker build -f guests/loop/Dockerfile -t nixie-loop .
#
#   /app/loop/main.js        the guest's bundle
#
# impd refuses a FROM that names its image with a variable, so each FROM writes out its version, and
# the Bun version equals .bun-version.

FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile --production --filter @heynixie/loop \
  && bun guests/loop/src/write-guest-bundle.ts --out /out/loop

FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643
COPY --from=build /out/loop /app/loop

RUN useradd --create-home --home-dir /home/nixie --shell /usr/sbin/nologin nixie
USER nixie
WORKDIR /home/nixie
ENV HOME=/home/nixie
CMD ["bun", "--no-install", "--no-env-file", "/app/loop/main.js"]
