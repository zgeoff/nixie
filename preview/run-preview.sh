#!/bin/sh
# Runs one nixie command in a test build of the source. The first start writes a secrets file with
# a throwaway deployment key, which only this preview ever holds. Its one model credential is a
# placeholder, because the host's credential broker adds the real one on the way out. The test build
# answers each image call with a stub, so the image keys are placeholders too.
set -eu

# empty in the image; a test runs the script under a temporary root
root=${NIXIE_PREVIEW_ROOT:-}
state=$root/var/lib/nixie-preview
app=$root/app

secrets=$state/secrets.yaml

if [ ! -f "$secrets" ]; then
  umask 077
  key=$(head -c 32 /dev/urandom | base64)
  printf 'deployment_key: %s\nmodel_credentials:\n  broker: held-by-the-broker\nconnector_credentials:\n  openai-images: invented-placeholder\n  gemini-images: invented-placeholder\n' "$key" > "$secrets"
fi

config=$app/preview/config.yaml

# The route step costs seconds in a small container, so the server writes the routed config at each
# start and every other command, which runs beside the server, reuses that file.
if [ -n "${NIXIE_PREVIEW_MODEL_ROUTE:-}" ]; then
  config=$state/config.yaml

  # serve may follow a flag, as in `--live serve`, so any argument named serve rewrites the file
  rewrite=false
  [ "$#" -eq 0 ] && rewrite=true
  for arg in "$@"; do
    [ "$arg" = serve ] && rewrite=true
  done

  if [ "$rewrite" = true ] || [ ! -f "$config" ]; then
    staged=$config.$$
    bun --define NIXIE_TEST_BUILD=true "$app/apps/server/src/run-preview-route-config.ts" \
      --route "$NIXIE_PREVIEW_MODEL_ROUTE" --source "$app/preview/config.yaml" --target "$staged" \
      || { rm -f "$staged"; exit 1; }
    mv "$staged" "$config"
  fi
fi

exec bun --define NIXIE_TEST_BUILD=true "$app/apps/server/src/main.ts" "$@" \
  --config "$config" --manifest "$app/preview/sandbox-manifest.json" \
  --sops "$app/preview/run-plain-sops.sh" --encoder "$app/node_modules/.cache/nixie-encoder"
