#!/usr/bin/env bash
set -euo pipefail
set +x
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=deploy/cloudrun/lib.sh
source "$DIR/lib.sh"

mode= action= project= region= revision= previous= image= account=
while (( $# )); do
  case "$1" in
    --apply|--dry-run) [[ -z "$mode" ]] || sw_die 'Specify one execution mode.'; mode=${1#--}; shift ;;
    --publish|--shutdown) [[ -z "$action" ]] || sw_die 'Specify one native action.'; action=${1#--}; shift ;;
    --project|--region|--revision|--previous|--image|--service-account)
      sw_value "$@"
      case "$1" in
        --project) project=$2 ;; --region) region=$2 ;; --revision) revision=$2 ;;
        --previous) previous=$2 ;; --image) image=$2 ;; --service-account) account=$2 ;;
      esac
      shift 2 ;;
    -h|--help)
      cat <<'HELP'
Usage: public-native.sh --project customer-mol --region europe-west1
  --publish --revision REV --previous PREV_REV --image IMAGE@sha256:DIGEST
  --service-account EMAIL [--dry-run|--apply]
  --shutdown [--dry-run|--apply]

Only customer-mol / europe-west1 / sommerwire-mcp is eligible. Dry-run performs no cloud calls.
Publish verifies the native mcp.sommerwire.app domain mapping, dedicated zero-key/zero-role SA,
exact public-native revision, and scales/limits before shifting traffic, disabling the default
*.run.app URL, and enabling anonymous invocation on sommerwire-mcp, then reads back live state.
HELP
      exit 0 ;;
    *) sw_die 'Unknown public-native option. See --help.' ;;
  esac
done

service=sommerwire-mcp
sw_public_target "$project" "$region" "$service"
sw_no_keys
mode=${mode:-dry-run}
target=(--project="$project" --region="$region")

case "$action" in
  shutdown)
    [[ -z "$revision$previous$image$account" ]] || sw_die 'Shutdown takes no release parameters.'
    if [[ "$mode" == apply ]]; then sw_require gcloud; fi
    sw_run "$mode" run services update "$service" "${target[@]}" --invoker-iam-check --ingress=internal --no-default-url ;;
  publish)
    [[ "$revision" =~ ^sommerwire-mcp-[a-z0-9-]+$ && "$previous" =~ ^sommerwire-mcp-[a-z0-9-]+$ && "$revision" != "$previous" ]] ||
      sw_die 'Specify distinct exact revisions.'
    [[ "$image" =~ ^europe-west1-docker\.pkg\.dev/customer-mol/rfguru/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$ &&
       "$account" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]@customer-mol\.iam\.gserviceaccount\.com$ ]] ||
      sw_die 'Supply the verified rfguru digest and dedicated customer-mol service account.'
    if [[ "$mode" == apply ]]; then
      sw_require gcloud
      sw_require python3
      exec python3 "$DIR/public-native.py" "$revision" "$previous" "$image" "$account"
    fi
    printf 'After verifying native domain mapping mcp.sommerwire.app -> sommerwire-mcp, keyless zero-role SA, and Ready public-native revision, run:\n'
    sw_run dry-run run services update-traffic "$service" "${target[@]}" --to-revisions="$revision=100" --clear-tags
    sw_run dry-run run services update "$service" "${target[@]}" --no-invoker-iam-check --ingress=all --no-default-url ;;
  *) sw_die 'Select --publish or --shutdown.' ;;
esac
