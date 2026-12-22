#!/bin/sh
# Runs one nixie command in the preview's test build. The first start writes a throwaway root key,
# which only this preview ever holds, and installs an empty store. The model credential is a
# placeholder, because the host's credential broker adds the real one on the way out.
set -eu
umask 077

nixie=/app/apps/nixie/dist/fault-build/run-fault-nixie.js
marker=/data/empty-on-start

# leaves a marker that makes the next start empty the preview, so its container stays the same one
# and keeps the host's proxy settings
if [ "$1" = empty-on-start ]; then
  touch "$marker"
  exit 0
fi

# takes the marker back when the restart failed, so no later start empties the preview unasked
if [ "$1" = keep-on-start ]; then
  rm -f "$marker"
  exit 0
fi

if [ "$1" = start ]; then
  if [ -f "$marker" ]; then
    # the marker goes last, so a start that dies in between empties the folder again
    find /data -mindepth 1 ! -path "$marker" -delete
    rm "$marker"
  fi

  if [ ! -f "$NIXIE_ROOT_KEY_PATH" ]; then
    head -c 32 /dev/urandom > "$NIXIE_ROOT_KEY_PATH"
    printf 'held-by-the-broker' > /data/placeholder
  fi

  if [ ! -f "$NIXIE_DATA_PATH" ]; then
    bun "$nixie" install
  fi
fi

exec bun "$nixie" "$@"
