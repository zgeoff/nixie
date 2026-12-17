# The nixie image: Bun on a slim base, the standard distribution bundled with bun build into the
# command, the store's SQLite worker beside it and the model guest, the web client's build, and the
# memory encoder's pinned model files with the ONNX Runtime package the bundle leaves external. It
# holds no other node_modules, no tests and no importer, and runs as a non-root user on a read-only
# root filesystem, with /data its one writable mount, a tmpfs at /tmp for SQLite's temp files, and
# the root key mounted as a file. It runs on linux x64 only, because it carries only the x64 build
# of the ONNX runtime.
# Build it from the repository root:
#   docker build -f apps/nixie/Dockerfile -t nixie .

FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /repo

# the encoder's model files at a fixed revision, each checked against the checksum the repo
# recorded; a file that differs fails the build. The list and the script go in first, so a source
# change leaves the download cached
COPY adapters/encoder-onnx/model-files.txt adapters/encoder-onnx/model-files.txt
COPY adapters/encoder-onnx/src/download/ adapters/encoder-onnx/src/download/
RUN bun adapters/encoder-onnx/src/download/run-pinned-download.ts adapters/encoder-onnx/model-files.txt /out/encoder

COPY . .

# the release build exits 1 when a test, a test helper or a testbed reaches the bundle; the web
# client's styles come from Panda's codegen, which the install skips with its scripts
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun apps/nixie/src/release/run-release-build.ts /out/app \
  && cd apps/web \
  && bun x panda codegen --silent \
  && bun x vite build --outDir /out/app/web --emptyOutDir --logLevel error

# a bundle cannot inline a native addon, so onnxruntime-node sits beside it with its linux-x64
# binary alone, and onnxruntime-common, the one package it loads
RUN ORT=$(echo node_modules/.bun/onnxruntime-node@*/node_modules/onnxruntime-node) \
  && COMMON=$(echo node_modules/.bun/onnxruntime-common@*/node_modules/onnxruntime-common) \
  && mkdir -p /out/app/node_modules/onnxruntime-node/bin/napi-v6/linux /out/app/node_modules/onnxruntime-common \
  && cp -r "$ORT/package.json" "$ORT/dist" /out/app/node_modules/onnxruntime-node/ \
  && cp -r "$ORT/bin/napi-v6/linux/x64" /out/app/node_modules/onnxruntime-node/bin/napi-v6/linux/ \
  && cp -r "$COMMON/package.json" "$COMMON/dist" /out/app/node_modules/onnxruntime-common/

FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643
COPY --from=build /out/app/ /app/
COPY --from=build /out/encoder/ /app/encoder/

# ONNX Runtime reads this when it loads, so it sends no telemetry and logs no telemetry warning
ENV ORT_DISABLE_TELEMETRY=1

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
# the web client nixie serves once the deployment sets NIXIE_PORT; unset, it runs headless.
# nixie listens on the container's loopback only, so run it with --network host to reach it; a
# published port on the default bridge network answers connection refused
ENV NIXIE_WEB_DIR=/app/web
# memory searches by meaning with the pinned encoder the image carries
ENV NIXIE_ENCODER_DIR=/app/encoder

ENTRYPOINT ["bun", "/app/main.js"]
CMD ["start"]
