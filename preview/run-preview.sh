#!/bin/sh
# Runs one nixie command in the preview's test build. The first start writes a throwaway root key,
# which only this preview ever holds, and installs an empty store. The model credential is a
# placeholder, because the host's credential broker adds the real one on the way out.
set -eu
umask 077

nixie=/app/apps/nixie/dist/fault-build/run-fault-nixie.js

if [ "$1" = start ]; then
  if [ ! -f "$NIXIE_ROOT_KEY_PATH" ]; then
    head -c 32 /dev/urandom > "$NIXIE_ROOT_KEY_PATH"
    printf 'held-by-the-broker' > /data/placeholder
  fi

  if [ ! -f "$NIXIE_DATA_PATH" ]; then
    bun "$nixie" install
  fi

  # signs in each browser that opens the preview
  bun /app/preview/serve-sign-in.ts "$nixie" &
fi

exec bun "$nixie" "$@"
