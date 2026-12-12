# The conversation image: Bun, the conversation guest's 2 bundles and the Agent SDK's CLI, and
# nothing of the workspace. The guest runs one Agent SDK turn per command over framed stdin and
# stdout. Build it from the repository root:
#   docker build -f guests/conversation/Dockerfile -t nixie-conversation .
#
#   /app/conversation/main.js    the turn entry's bundle
#   /app/conversation/check.js   the check entry's bundle
#   /app/claude                  the CLI

FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /repo
COPY . .
RUN bun install --frozen-lockfile --production --filter @heynixie/conversation

# The runtime base is Debian, so the CLI is the glibc one. The bundles name the CLI's path in the
# image, and the glob must match exactly one file.
RUN set -eu \
  && mkdir -p /out/conversation \
  && bun guests/conversation/src/write-guest-bundles.ts --out /out/conversation --cli-path /app/claude \
  && set -- node_modules/.bun/@anthropic-ai+claude-agent-sdk-linux-x64@*/node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude \
  && [ "$#" -eq 1 ] && [ -f "$1" ] \
  && cp "$1" /out/claude

FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643
COPY --from=build /out/conversation /app/conversation
COPY --from=build --chmod=0755 /out/claude /app/claude

# The SDK keeps its sessions under the guest's home, which the sandbox passes as HOME.
RUN useradd --create-home --home-dir /home/nixie --shell /usr/sbin/nologin nixie
USER nixie
WORKDIR /home/nixie
ENV HOME=/home/nixie
CMD ["bun", "--no-install", "/app/conversation/main.js"]
