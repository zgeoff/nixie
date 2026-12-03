#!/usr/bin/env bash
# Builds and packs a workspace package at a release's version, into a folder, and publishes nothing:
#   pack-npm-package.sh <package dir> <version> <output dir>
# The release packs the Kubernetes component in deploy/pulumi-k8s and the API contract in
# libs/contract. The workspace keeps each at 0.0.0 and exports its TypeScript source, so a release
# pull request bumps no version that bun.lock records. For the pack, the script writes the version,
# and swaps the exports for a JavaScript build and its declarations, because Node refuses TypeScript
# inside node_modules; it restores package.json after. bun packs it, because npm would ship the
# catalog: protocol verbatim. The Kubernetes component runs the release's nixie-backup image as its
# backup job's default, so for it the script reads that image, named <repository>@sha256:<digest>,
# from BACKUP_IMAGE, and writes it by the version tag and the digest into the source the build
# bundles, which it restores after. A job with no credential runs this script, and the release job
# publishes the tarball it leaves.
set -euo pipefail

package=$1
version=$2
out=$3
name=$(jq -r .name "$package/package.json")
image_source="$package/src/release-backup-image.ts"
placeholder='export const releaseBackupImage: string | null = null;'

backup_ref=
if [[ $name == @heynixie/pulumi-k8s ]]; then
  if [[ ! ${BACKUP_IMAGE:-} =~ ^([a-z0-9./_-]+)@(sha256:[0-9a-f]{64})$ ]]; then
    echo "::error::$name needs BACKUP_IMAGE to name the release's backup image as <repository>@sha256:<digest>"
    exit 1
  fi
  backup_ref="${BASH_REMATCH[1]}:$version@${BASH_REMATCH[2]}"
  if ! grep -qxF "$placeholder" "$image_source"; then
    echo "::error::$image_source holds no placeholder for the release's backup image"
    exit 1
  fi
fi

work=$(mktemp -d)
cp "$package/package.json" "$work/package.json"
if [[ -n $backup_ref ]]; then
  cp "$image_source" "$work/release-backup-image.ts"
fi
restore() {
  cp "$work/package.json" "$package/package.json"
  if [[ -n $backup_ref ]]; then
    cp "$work/release-backup-image.ts" "$image_source"
  fi
  rm -rf "$package/dist" "$work"
}
trap restore EXIT

if [[ -n $backup_ref ]]; then
  sed -i "s#^export const releaseBackupImage: string | null = null;\$#export const releaseBackupImage: string | null = '$backup_ref';#" "$image_source"
fi

(
  cd "$package"
  bun build src/index.ts --outdir dist --target node --format esm --packages external > /dev/null
  bunx tsrs -p tsconfig.build.json
  # node16 resolution needs an extension on each relative import, and the source writes none
  find dist -name '*.d.ts' -exec sed -i -E \
    "s#((from |import\()(['\"])(\.\.?/)+[a-z0-9_/-]+)(['\"])#\1.js\5#g" {} +
)
jq --arg version "$version" '.version = $version
  | .exports = { ".": { types: "./dist/index.d.ts", default: "./dist/index.js" } }
  | .files = ["README.md", "dist"]' "$work/package.json" > "$package/package.json"
(cd "$package" && bun pm pack --destination "$work" --quiet > /dev/null)
tarball=$(find "$work" -maxdepth 1 -name '*.tgz')

packed=$(tar -xzOf "$tarball" package/package.json)
if [[ $(jq -r .version <<< "$packed") != "$version" ]]; then
  echo "::error::the packed $name holds version $(jq -r .version <<< "$packed"), not $version"
  exit 1
fi
if jq -e '[.. | strings | select(startswith("catalog:") or startswith("workspace:"))] | length > 0' \
  <<< "$packed" > /dev/null; then
  echo "::error::the packed $name still names a catalog: or workspace: version"
  exit 1
fi
if tar -tzf "$tarball" | grep -E '\.ts$' | grep -vE '\.d\.ts$'; then
  echo "::error::the packed $name holds the TypeScript source above"
  exit 1
fi

if [[ -n $backup_ref ]] && ! tar -xzOf "$tarball" package/dist/index.js | grep -qF "$backup_ref"; then
  echo "::error::the packed $name does not run $backup_ref as its backup job's default"
  exit 1
fi

# each module the build imports must be a package the tarball declares, so the published entry
# reaches no workspace package and no runtime module, such as bun:sqlite or node:fs, that a client
# lacks
mkdir "$work/unpacked"
tar -xzf "$tarball" -C "$work/unpacked"
declared=$(jq -r '(.dependencies // {}) + (.peerDependencies // {}) | keys[]' <<< "$packed")
undeclared=$(grep -rhoE "(from |import\()['\"][^'\"./][^'\"]*['\"]" "$work/unpacked/package/dist" |
  sed -E "s#^(from |import\()['\"]##; s#['\"]\$##; s#^((@[^/]+/)?[^/]+).*#\1#" | sort -u |
  grep -vxF -f <(printf '%s\n' "$declared") || true)
if [[ -n $undeclared ]]; then
  echo "::error::the packed $name imports modules it does not declare as dependencies: ${undeclared//$'\n'/ }"
  exit 1
fi
# node16 resolution finds a relative import of a declaration only by its full file name
bare=$(grep -rhoE --include='*.d.ts' "(from |import\()['\"]\.\.?/[^'\"]*['\"]" \
  "$work/unpacked/package/dist" | grep -vE "\.js['\"]\$" || true)
if [[ -n $bare ]]; then
  echo "::error::the packed $name has declaration imports with no .js extension: ${bare//$'\n'/ }"
  exit 1
fi

mkdir -p "$out"
cp "$tarball" "$out/"
