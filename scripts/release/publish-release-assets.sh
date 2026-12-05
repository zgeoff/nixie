#!/usr/bin/env bash
# Uploads a release's config schema, definitions manifest schema and definitions rules schema, then
# its release.json, to the GitHub release of <tag>:
#   publish-release-assets.sh <tag> <release.json>
# release.json goes last and only after the schema uploads succeed, so a reader that finds it finds
# the schema it points to. A rerun uploads only the assets the release lacks, and replaces none.
set -euo pipefail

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

held=$(gh release view "$tag" --json assets --jq '.assets[].name')
for file in "$schema" "$manifest_schema" "$rules_schema" "$manifest"; do
  grep -qxF "$(basename "$file")" <<< "$held" || gh release upload "$tag" "$file"
done
