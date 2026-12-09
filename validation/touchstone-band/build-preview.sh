#!/usr/bin/env bash
# Build the allowlisted Pages preview from the current checkout without committing or staging it.
set -euo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 NEW_OUTPUT_DIRECTORY" >&2; exit 2; }
root=$(git rev-parse --show-toplevel)
out=$(realpath -m -- "$1")
mkdir -- "$out"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cd "$root"
base=$(git rev-parse HEAD)
base_tree=$(git rev-parse 'HEAD^{tree}')
objects=$(git rev-parse --path-format=absolute --git-path objects)
export LC_ALL=C GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
git init -q --bare "$scratch/repo"
export GIT_DIR="$scratch/repo" GIT_WORK_TREE="$root" GIT_ALTERNATE_OBJECT_DIRECTORIES="$objects"
git read-tree "$base"
# Include the uncommitted candidate in the scratch tree. The official Pages manifest
# independently controls which of these files enter the archive.
git add -u -- .
git add -- mcp/src/touchstone.js mcp/test/touchstone-band.test.js \
  validation/touchstone-band/{build-preview.sh,catalog.test.mjs}
while IFS= read -r file; do
  case "$file" in touchstone/*) git --literal-pathspecs add -- "$file" ;; esac
done < .github/pages/manifest.txt
tree=$(git write-tree)
if [[ "$tree" != "$base_tree" ]]; then
  git replace "$base_tree" "$tree"
fi
printf 'Base commit %s\nLocal preview tree %s\n' "$base" "$tree"
node .github/pages/build-artifact.js build "$base" "$scratch/site" "$out/inventory.sha256"
tar --dereference --hard-dereference --directory "$scratch/site" -cf "$out/artifact.tar" --exclude=.git --exclude=.github .
node .github/pages/build-artifact.js verify-tar "$out/artifact.tar" "$out/inventory.sha256"
mkdir "$out/site"
tar -xf "$out/artifact.tar" -C "$out/site"
(cd "$out/site" && sha256sum --strict --quiet -c "$out/inventory.sha256")
