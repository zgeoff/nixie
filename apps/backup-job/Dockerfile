# The nixie-backup image: the backup job bundled with bun build on a slim Bun base, and the restic
# binary at the version and checksum that binaries.txt pins. It opens no database and holds no
# deployment key: it reads only the staging directory, mounted at /backup, and the repo passwords
# and backend credentials in its environment. It runs as nixie's user, so the files it writes in
# staging are ones nixie can remove. The nixie-backup command on the PATH runs the job's commands.
# Build it from the repository root:
#   docker build -f apps/backup-job/Dockerfile -t nixie-backup .

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build
WORKDIR /repo

# bzip2 unpacks an archive only after its checksum passes, so the unpinned package never decides
# which restic the image holds
RUN apt-get update \
  && apt-get install -y --no-install-recommends bzip2 \
  && rm -rf /var/lib/apt/lists/*

# binaries.txt alone, so a source change leaves the download cached
COPY apps/backup-job/binaries.txt apps/backup-job/binaries.txt
# each pinned binary, checked against the checksum the repo recorded, never one fetched with it;
# a release download can answer HTTP 504 for a while, so each download tries 4 times
RUN mkdir -p /out/bin \
  && grep -v '^#' apps/backup-job/binaries.txt | while read -r name version url sum; do \
    for attempt in 1 2 3 4; do \
      URL="$url" OUT="/tmp/$name.bz2" bun -e 'const response = await fetch(process.env.URL); if (!response.ok) throw new Error(`${process.env.URL} answered HTTP ${response.status}`); await Bun.write(process.env.OUT, response)' \
        && break; \
      [ "$attempt" -lt 4 ] && sleep $((attempt * 10)) || exit 1; \
    done \
    && echo "$sum  /tmp/$name.bz2" | sha256sum -c - \
    && bunzip2 -c "/tmp/$name.bz2" > "/out/bin/$name" \
    && chmod 0755 "/out/bin/$name" \
    && "/out/bin/$name" version | grep -q " $version " \
    || exit 1; \
  done

COPY . .
# --development, because tiny-invariant drops each message in a production build
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun build apps/backup-job/src/main.ts --target bun --development --define NIXIE_TEST_BUILD=false \
    --outfile /out/app/main.js

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
COPY --from=build /out/bin/restic /usr/local/bin/restic
COPY --from=build /out/app/ /app/

RUN printf '#!/bin/sh\nexec bun /app/main.js "$@"\n' > /usr/local/bin/nixie-backup \
  && chmod 0755 /usr/local/bin/nixie-backup
RUN groupadd --gid 10001 nixie \
  && useradd --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin nixie
USER 10001:10001
WORKDIR /app
ENV NIXIE_BACKUP_STAGING_DIR=/backup
VOLUME /backup

ENTRYPOINT ["bun", "/app/main.js"]
CMD ["run"]
