#!/usr/bin/env bash
# Uploads a release's config schema, definitions manifest schema and definitions rules schema, then
# its release.json, to the GitHub release of <tag>:
#   publish-release-assets.sh <tag> <release.json>
# release.json goes last and only after the schema uploads succeed, so a reader that finds it finds
# the schema it points to. A rerun skips each asset that holds the same bytes and deletes none.
set -euo pipefail

upload=$(dirname "${BASH_SOURCE[0]}")/upload-release-asset.sh
tag=$1
manifest=$2
schema=apps/server/config.schema.json
manifest_schema=modules/definitions/definitions-manifest.schema.json
rules_schema=modules/policy/definitions-rules.schema.json

asset=$(jq -r .configSchema.asset "$manifest")
if [[ $asset != "$(basename "$schema")" ]]; then
  echo "::error::release.json points to the asset $asset, but the release uploads $(basename "$schema")"
  exit 1
fi

bash "$upload" "$tag" "$schema"
bash "$upload" "$tag" "$manifest_schema"
bash "$upload" "$tag" "$rules_schema"
bash "$upload" "$tag" "$manifest"
