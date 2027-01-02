# The preview image: the test build of nixie that the end-to-end tests run, which runs the model's
# guest as a process beside nixie, so a preview needs no sandbox host. It signs in every browser
# that opens it and answers `bun verify`, so it is never a release image. Build it from the repository root:
#   docker build -f preview/Dockerfile -t nixie-preview .

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8
WORKDIR /app

# the database client that `bun verify db query` reads the preview's store with
RUN apt-get update -qq \
  && apt-get install -y -qq --no-install-recommends sqlite3 \
  && rm -rf /var/lib/apt/lists/*

# the search model's files, each checked against the checksum the repo recorded. The list and the
# script go in first, so a source change leaves the download cached
COPY adapters/encoder-onnx/model-files.txt adapters/encoder-onnx/model-files.txt
COPY adapters/encoder-onnx/src/download/ adapters/encoder-onnx/src/download/
RUN bun adapters/encoder-onnx/src/download/run-pinned-download.ts adapters/encoder-onnx/model-files.txt /opt/encoder

COPY . .

# a bundle cannot inline a native addon, so onnxruntime-node sits beside the test build with its
# linux-x64 binary and the one package it loads. The web client's styles come from Panda's codegen,
# which the install skips with its scripts. The installed packages go in the same step, because a
# later one could not take them out of the image. The download cache is a mount, so a later build on
# the same host downloads no package again
RUN --mount=type=cache,target=/root/.bun/install/cache \
  bun install --frozen-lockfile --ignore-scripts \
  && bun apps/nixie/src/test-utils/recover/write-fault-build.ts \
  && bun build preview/run-preview.ts --target bun --outfile preview/dist/run-preview.js \
  && (cd libs/design-system && bun x panda codegen --silent) \
  && (cd apps/web \
    && WEB_ENTRY=../nixie/web/main.ts bun x vite build --outDir /opt/web --emptyOutDir --logLevel error) \
  && ORT=$(echo node_modules/.bun/onnxruntime-node@*/node_modules/onnxruntime-node) \
  && COMMON=$(echo node_modules/.bun/onnxruntime-common@*/node_modules/onnxruntime-common) \
  && OUT=apps/nixie/dist/fault-build/node_modules \
  && mkdir -p "$OUT/onnxruntime-node/bin/napi-v6/linux" "$OUT/onnxruntime-common" \
  && cp -r "$ORT/package.json" "$ORT/dist" "$OUT/onnxruntime-node/" \
  && cp -r "$ORT/bin/napi-v6/linux/x64" "$OUT/onnxruntime-node/bin/napi-v6/linux/" \
  && cp -r "$COMMON/package.json" "$COMMON/dist" "$OUT/onnxruntime-common/" \
  && rm -rf node_modules \
  && groupadd --gid 10001 nixie \
  && useradd --uid 10001 --gid 10001 --create-home --home-dir /home/nixie --shell /usr/sbin/nologin nixie \
  && mkdir /data \
  && chown nixie:nixie /data

USER 10001:10001
VOLUME /data

ENV NIXIE_DATA_PATH=/data/nixie.db
ENV NIXIE_ROOT_KEY_PATH=/data/root.key
ENV NIXIE_WEB_DIR=/opt/web
ENV NIXIE_ENCODER_DIR=/opt/encoder
# ONNX Runtime reads this when it loads, so it sends no telemetry and logs no telemetry warning
ENV ORT_DISABLE_TELEMETRY=1

CMD ["bun", "/app/preview/dist/run-preview.js"]
