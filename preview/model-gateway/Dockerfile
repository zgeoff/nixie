# Build with preview/model-gateway as the context.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8

WORKDIR /gateway
COPY --chmod=0644 *.ts ./
RUN bun build main.ts --target=bun --outfile=/gateway/main.js

# readable whatever the umask of the checkout. In a folder of its own, the folder would take the same
# mode, and nobody could open it
COPY --chmod=0644 config.yaml /etc/model-gateway.yaml

RUN groupadd --gid 10001 gateway \
  && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin gateway \
  && mkdir /data \
  && chown gateway:gateway /data

USER 10001:10001
VOLUME /data

CMD ["sh", "-c", "umask 077 && exec bun /gateway/main.js"]
