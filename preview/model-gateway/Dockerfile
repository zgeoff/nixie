# The preview's model gateway: the released binary that counts what the preview spends on the model
# and refuses each call past the limit in config.yaml. The build context is this folder.

# the image the preview's Dockerfile names, so a host pulls one Bun image
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8

ADD --checksum=sha256:536c749f541ceeece1c7b1c89bba1a736b2bf221e907dae8cbc2156b7ab226d4 --chmod=0755 \
  https://github.com/zgeoff/nixie/releases/download/v0.183.1/model-gateway-linux-x64 \
  /usr/local/bin/model-gateway

# readable whatever the umask of the checkout. In a folder of its own, the folder would take the same
# mode, and nobody could open it
COPY --chmod=0644 config.yaml /etc/model-gateway.yaml

RUN groupadd --gid 10001 gateway \
  && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin gateway \
  && mkdir /data \
  && chown gateway:gateway /data

USER 10001:10001
VOLUME /data

# the gateway refuses to start with no control token, though nothing in the preview calls its control
# listener
CMD ["sh", "-c", "umask 077 && { test -s /data/control-token || od -An -N32 -tx1 /dev/urandom | tr -d ' \\n' > /data/control-token; } && exec model-gateway serve --config /etc/model-gateway.yaml"]
