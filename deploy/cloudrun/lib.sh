#!/usr/bin/env bash
# Shared Cloud Run deployment checks. Callers set strict shell options.

readonly SW_HOSTED_HOST=mcp.sommerwire.app
readonly SW_PORT=8080

sw_die() { printf 'sommerwire deploy: %s\n' "$*" >&2; exit 1; }
sw_require() { command -v "$1" >/dev/null || sw_die "Required command missing: $1"; }
sw_value() { [[ $# -ge 2 && -n "$2" && "$2" != --* ]] || sw_die "Missing value for $1."; }

sw_target() {
  [[ "$1" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]] || sw_die 'A valid explicit --project is required.'
  [[ "$2" =~ ^[a-z]+-[a-z]+[0-9]+$ ]] || sw_die 'A valid explicit --region is required.'
  [[ "$3" =~ ^[a-z]([a-z0-9-]{0,47}[a-z0-9])?$ ]] || sw_die 'A valid Cloud Run service name is required.'
}

sw_public_target() {
  [[ "$1" == customer-mol && "$2" == europe-west1 && "$3" == sommerwire-mcp ]] ||
    sw_die 'Public release is scoped to customer-mol / europe-west1 / sommerwire-mcp.'
}

sw_proxy_host() {
  [[ "$1" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+run\.app$ ]] ||
    sw_die 'Proxy Host must be one lowercase run.app hostname without a scheme or port.'
}

sw_no_keys() {
  [[ -z "${GOOGLE_APPLICATION_CREDENTIALS:-}${CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE:-}${CLOUDSDK_AUTH_ACCESS_TOKEN_FILE:-}${CLOUDSDK_AUTH_ACCESS_TOKEN:-}" ]] ||
    sw_die 'Unset credential-file and access-token overrides. Use the locally authenticated gcloud CLI.'
}

sw_gcloud() {
  CLOUDSDK_CORE_LOG_HTTP=false CLOUDSDK_CORE_DISABLE_PROMPTS=true gcloud --quiet "$@"
}

sw_print() { printf '  %q' "$1"; shift; printf ' %q' "$@"; printf '\n'; }
sw_run() {
  local mode=$1
  shift
  if [[ "$mode" == dry-run ]]; then sw_print gcloud --quiet "$@"; else sw_gcloud "$@"; fi
}

sw_bundle() {
  local root=$1 file
  local files=(Dockerfile .dockerignore LICENSE
    index.html engine.js structgen.js hexgen.js efhwgen.js share.js topology.js mcp/package.json mcp/package-lock.json
    mcp/src/{app,core,http,http-budget,http-server,server,solve-worker,solver,tools,touchstone}.js
    touchstone/catalog.mjs
    touchstone/1m/antenna.s2p touchstone/1m/antenna.json
    touchstone/1p5m/antenna.s2p touchstone/1p5m/antenna.json
    touchstone/holdout-1p75m/antenna.s2p touchstone/holdout-1p75m/antenna.json
    touchstone/2m/antenna.s2p touchstone/2m/antenna.json)
  for file in "${files[@]}"; do
    [[ -f "$root/$file" && ! -L "$root/$file" ]] || sw_die "Missing or symlinked runtime file: $file"
  done
}

sw_private_service() {
  local service=$1
  shift
  # Cloud Run's service IAM policy is separate from the service's invoker-check setting.
  sw_gcloud run services get-iam-policy "$service" "$@" --format=json | python3 -c '
import json, sys
policy = json.load(sys.stdin)
if not isinstance(policy, dict) or any(
    member in ("allUsers", "allAuthenticatedUsers")
    for binding in policy.get("bindings", []) for member in binding.get("members", [])
):
    sys.exit("Refusing a service with an unverified or broad IAM binding.")'
}
