#!/usr/bin/env bash
set -euo pipefail
set +x
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=deploy/cloudrun/lib.sh
source "$DIR/lib.sh"

case "${1:-}" in
  --help|-h)
    cat <<'HELP'
Usage: check.sh --mode local
       check.sh --mode preflight --project ID --region REGION [--service NAME] [--dry-run|--live]
       check.sh --mode smoke --url BASE_URL [--auth-stdin|--public-native] [--expect-direct-denied]

Preflight is read-only and defaults to dry-run. Smoke uses the official MCP SDK.
Use --auth-stdin for private HTTPS or --public-native for anonymous requests.
HELP
    exit 0 ;;
  '') ;;
  --mode) sw_value "$@" ;;
  *) sw_die 'Select a mode with --mode. See --help.' ;;
esac
mode=${2:-local}
if (( $# )); then shift 2; fi

case "$mode" in
  local)
    [[ $# == 0 ]] || sw_die 'Local file checks take no additional arguments.'
    root=$DIR/../..
    sw_bundle "$root"
    grep -Fxq 'USER node' "$root/Dockerfile" || sw_die 'Dockerfile must run as the non-root node user.'
    grep -Fxq 'CMD ["node", "mcp/src/http.js"]' "$root/Dockerfile" || sw_die 'Unexpected runtime entrypoint.'
    grep -Fq 'npm ci --omit=dev' "$root/Dockerfile" || sw_die 'Build must install locked production dependencies.'
    [[ $(grep -m1 -Ev '^([[:space:]]*#|[[:space:]]*$)' "$root/.dockerignore") == '*' ]] || sw_die 'Expected a build-context allowlist.'
    for subtree in 'mcp/**' 'mcp/src/**' 'touchstone/**'; do
      grep -Fxq "$subtree" "$root/.dockerignore" || sw_die "Missing recursive exclusion for $subtree."
    done
    printf 'Local runtime manifest and Dockerfile checks passed.\n' ;;
  smoke)
    sw_require node
    exec env -u NODE_OPTIONS -u NODE_DEBUG -u NODE_DEBUG_NATIVE -u NODE_TLS_REJECT_UNAUTHORIZED \
      node "$DIR/smoke.mjs" "$@" ;;
  preflight)
    project= region= service=sommerwire-mcp-canary execution=
    while (( $# )); do
      case "$1" in
        --live|--dry-run) [[ -z "$execution" ]] || sw_die 'Specify one execution mode.'; execution=${1#--}; shift ;;
        --project|--region|--service)
          sw_value "$@"
          case "$1" in
            --project) project=$2 ;; --region) region=$2 ;; --service) service=$2 ;;
          esac
          shift 2 ;;
        *) sw_die 'Unknown preflight option. See --help.' ;;
      esac
    done
    sw_target "$project" "$region" "$service"
    sw_no_keys
    execution=${execution:-dry-run}
    if [[ "$execution" == live ]]; then sw_require gcloud; fi
    target=(--project="$project" --region="$region")
    sw_run "$execution" projects describe "$project" --project="$project" --format='value(projectId,projectNumber,lifecycleState)'
    sw_run "$execution" services list --enabled --project="$project" --format='value(config.name)'
    sw_run "$execution" run services list "${target[@]}" --filter="metadata.name=$service" --format='table(metadata.name,status.url)'
    if ! sw_run "$execution" beta run domain-mappings list "${target[@]}" --format='table(metadata.name,spec.routeName)'; then
      printf 'Domain mapping inventory unavailable. Confirm region support and access.\n' >&2
    fi
    ;;
  *) sw_die 'Select local, preflight, or smoke.' ;;
esac
