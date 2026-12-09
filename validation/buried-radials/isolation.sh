#!/usr/bin/env bash
# Build the two exact Git trees using a private object database and index.
set -euo pipefail
export LC_ALL=C
export TZ=UTC
root=$(git rev-parse --show-toplevel)
cd "$root"
base=2b58378ad8c21a759d002b256519886070f619de
lane=validation/buried-radials
out=$(realpath -m "${1:?supply a NEW evidence directory}")
mkdir "$out"
exec 3>"$out/commands.log"
BASH_XTRACEFD=3
set -x
test "$(git rev-parse HEAD)" = "$base"
test "$(git branch --show-current)" = ai/sw-buried-radials
git diff --exit-code HEAD
git diff --check
git status --porcelain=v1 -uall > "$out/status.txt"
git ls-files --others --exclude-standard > "$out/untracked.txt"
test -s "$out/untracked.txt"
if grep -v "^$lane/" "$out/untracked.txt"; then exit 1; fi
# Include every candidate file, including anything accidentally ignored in the lane.
find "$lane" -type f | LC_ALL=C sort > "$out/lane.txt"
cmp "$out/lane.txt" "$out/untracked.txt"
xargs -d '\n' sha256sum < "$out/lane.txt" > "$out/tested-lane.sha256"
objects=$(git rev-parse --path-format=absolute --git-path objects)
mkdir "$out/tmp"
export TMPDIR="$out/tmp"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
git init -q --bare "$out/snapshot.git"
printf '%s\n' "$objects" > "$out/snapshot.git/objects/info/alternates"
export GIT_DIR="$out/snapshot.git" GIT_WORK_TREE="$root" GIT_INDEX_FILE="$out/index"
git read-tree "$base"
git add -f -- "$lane"
git diff --cached --check "$base"
tree=$(git write-tree)
export GIT_AUTHOR_NAME='Offline snapshot' GIT_COMMITTER_NAME='Offline snapshot'
export GIT_AUTHOR_EMAIL='snapshot@localhost' GIT_COMMITTER_EMAIL='snapshot@localhost'
export GIT_AUTHOR_DATE='2000-01-01T00:00:00Z' GIT_COMMITTER_DATE='2000-01-01T00:00:00Z'
candidate=$(git -c commit.gpgsign=false commit-tree "$tree" -p "$base" -m 'Unreferenced exact candidate for offline Pages builder')
printf '%s\n' "$candidate" > "$out/candidate.id"
git diff-tree --no-commit-id --name-status -r "$base" "$candidate" > "$out/tree-delta.txt"
git ls-tree -r "$candidate" > "$out/candidate-tree.txt"
git diff --exit-code "$candidate" --
for which in base candidate; do
  sha=$base
  if [[ $which = candidate ]]; then sha=$candidate; fi
  node .github/pages/build-artifact.js build "$sha" "$out/$which.site" "$out/$which.inventory"
  tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --format=gnu --dereference --hard-dereference --directory "$out/$which.site" -cf "$out/$which.tar" --exclude=.git --exclude=.github .
  node .github/pages/build-artifact.js verify-tar "$out/$which.tar" "$out/$which.inventory"
  # Also verify the workflow's non-normalized archive, which carries filesystem times.
  tar --dereference --hard-dereference --directory "$out/$which.site" -cf "$out/$which.workflow.tar" --exclude=.git --exclude=.github .
  node .github/pages/build-artifact.js verify-tar "$out/$which.workflow.tar" "$out/$which.inventory"
done
cmp "$out/base.inventory" "$out/candidate.inventory"
cmp "$out/base.tar" "$out/candidate.tar"
node .github/pages/build-artifact.js compare "$base" "$candidate"
if grep -F "$lane/" "$out/candidate.inventory"; then exit 1; fi
# Independently audit the current flat list of Docker re-inclusions. Root '*'
# excludes everything else. A new pattern syntax needs an explicit audit.
test "$(awk '!/^#/ && NF {print;exit}' .dockerignore)" = '*'
sed -n 's/^!//p' .dockerignore > "$out/docker-reincludes.txt"
if grep -E '[*?]|\[|^validation(/|$)' "$out/docker-reincludes.txt"; then exit 1; fi
while IFS= read -r p; do if [[ -f $p ]]; then sha256sum "$p"; fi; done < "$out/docker-reincludes.txt" > "$out/docker-files.sha256"
git diff --exit-code "$base" "$candidate" -- Dockerfile .dockerignore deploy mcp touchstone index.html engine.js structgen.js hexgen.js efhwgen.js share.js topology.js
bash deploy/cloudrun/check.sh --mode local
rg -n 'const FILES|readFileSync' mcp/src/app.js > "$out/mcp-app-loader.txt"
rg -n 'catalog\.mjs|const root = new URL' mcp/src/touchstone.js > "$out/mcp-catalog-loader.txt"
if rg -n 'validation/buried-radials' mcp/src Dockerfile; then exit 1; fi
# Replay the exact original guard on base blobs and compare every test outcome.
for which in base candidate; do
  sha=$base
  if [[ $which = candidate ]]; then sha=$candidate; fi
  dir="$out/$which.guard"
  mkdir -p "$dir/validation"
  for f in engine.js validation/buried-wires.test.js; do git show "$sha:$f" > "$dir/$f"; done
  (cd "$dir" && node --test --test-reporter=tap validation/buried-wires.test.js) > "$out/$which.guard.tap"
  awk '/^(ok |not ok |# (tests|pass|fail) )/' "$out/$which.guard.tap" > "$out/$which.guard.outcomes"
done
cmp "$out/base.guard.outcomes" "$out/candidate.guard.outcomes"
(cd "$out" && sha256sum {base,candidate}.{inventory,tar} tested-lane.sha256)
