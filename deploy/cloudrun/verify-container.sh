#!/usr/bin/env bash
set -euo pipefail
set +x
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=deploy/cloudrun/lib.sh
source "$DIR/lib.sh"
access=private-preview
smoke_args=()
if [[ $# == 1 && "$1" == --public-native ]]; then
  access=public-native
  smoke_args+=("$1")
else
  [[ $# == 0 ]] || sw_die 'The only optional flag is --public-native.'
fi
sw_require docker
sw_require node
sw_require curl
"$DIR/check.sh" --mode local
docker version --format '{{.Server.Version}}' >/dev/null

root=$DIR/../..
image=sommerwire-mcp:local
docker build --platform=linux/amd64 --tag "$image" "$root"
docker run --rm --platform=linux/amd64 --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  --entrypoint node "$image" -e 'const a=require("node:assert/strict"), fs=require("node:fs");
    a.ok(process.getuid() > 0); a.throws(() => fs.accessSync("/app", fs.constants.W_OK));'

container=$(docker run --rm --detach --platform=linux/amd64 --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --publish "127.0.0.1::$SW_PORT" \
  --env SOMMERWIRE_MCP_BIND=0.0.0.0 --env SOMMERWIRE_MCP_ACCESS="$access" "$image")
trap 'docker stop "$container" >/dev/null 2>&1 || true' EXIT
address=$(docker port "$container" "$SW_PORT/tcp")
[[ "$address" =~ ^127\.0\.0\.1:[0-9]+$ ]] || sw_die 'Expected one loopback port binding.'
ready=false
for ((attempt = 0; attempt < 40; attempt++)); do
  if curl -qfsS --noproxy '*' --max-time 1 "http://$address/healthz" >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 0.25
done
[[ "$ready" == true ]] || sw_die 'Container did not serve /healthz.'
"$DIR/check.sh" --mode smoke --url "http://$address" "${smoke_args[@]}"
