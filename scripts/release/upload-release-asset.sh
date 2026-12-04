#!/usr/bin/env bash
# Attaches a file to the GitHub release of <tag>, with GH_REPO naming the repository:
#   upload-release-asset.sh <tag> <file>
# It uploads the file when the release holds no asset of its name, skips it when the asset holds the
# same bytes, and fails when the asset holds other bytes. It never deletes an asset, because a
# person or another run may have published it, and a delete before a failed upload leaves neither
# file.
set -euo pipefail

tag=$1
file=$2
name=$(basename "$file")

local_digest="sha256:$(sha256sum "$file" | cut -d' ' -f1)"

held_digest=$(gh api "repos/$GH_REPO/releases/tags/$tag" |
  jq -r --arg name "$name" '[.assets[] | select(.name == $name)] | if length == 0 then "absent" else (.[0].digest // "unknown") end')

if [[ $held_digest == absent ]]; then
  gh release upload "$tag" "$file"
elif [[ $held_digest == "$local_digest" ]]; then
  echo "$tag already holds $name with the same bytes"
else
  echo "::error::$tag already holds $name with the digest $held_digest, and this run has $local_digest; it deletes nothing, so settle the asset by hand"
  exit 1
fi
