# The preview image: the test build of nixie that the end-to-end tests run, which runs the model's
# guest as a process beside nixie, so a preview needs no sandbox host. It holds the tracked sources
# and their node_modules, and is never a release image. Build it from the repository root:
#   docker build -f preview/Dockerfile -t nixie-preview .

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8
WORKDIR /app

# the search model's files, each checked against the checksum the repo recorded. The list and the
# script go in first, so a source change leaves the download cached
COPY adapters/encoder-onnx/model-files.txt adapters/encoder-onnx/model-files.txt
COPY adapters/encoder-onnx/src/download/ adapters/encoder-onnx/src/download/
RUN bun adapters/encoder-onnx/src/download/run-pinned-download.ts adapters/encoder-onnx/model-files.txt /opt/encoder

COPY . .

# a bundle cannot inline a native addon, so onnxruntime-node is linked beside the test build; the web
# client's styles come from Panda's codegen, which the install skips with its scripts
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun apps/nixie/src/test-utils/recover/write-fault-build.ts \
  && (cd apps/web \
    && bun x panda codegen --silent \
    && bun x vite build --outDir /opt/web --emptyOutDir --logLevel error) \
  && mkdir -p apps/nixie/dist/fault-build/node_modules \
  && ln -s "$(echo /app/node_modules/.bun/onnxruntime-node@*/node_modules/onnxruntime-node)" \
    apps/nixie/dist/fault-build/node_modules/onnxruntime-node \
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

ENTRYPOINT ["/app/preview/run-preview.sh"]
CMD ["start"]
