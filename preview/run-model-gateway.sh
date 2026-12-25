#!/bin/sh
# Runs the preview's model gateway from the source in the preview image. The gateway refuses to
# start with no control token, so the first start writes a random one, though nothing in the preview
# calls the control listener.
set -eu

# empty in the image; a test runs the script under a temporary root
root=${NIXIE_PREVIEW_ROOT:-}
token=$root/data/control-token

if [ ! -s "$token" ]; then
  umask 077
  head -c 32 /dev/urandom | base64 > "$token"
fi

exec bun --define NIXIE_TEST_BUILD=false "$root/app/apps/model-gateway/src/main.ts" \
  --config "$root/app/preview/model-gateway.yaml"
