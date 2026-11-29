#!/usr/bin/env bash
set -euo pipefail
set +x
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=deploy/cloudrun/lib.sh
source "$DIR/lib.sh"

usage() {
  cat <<'HELP'
Usage: rollback.sh --project ID --region REGION --service NAME
                   (--to-revision NAME | --emergency-lockdown) [--dry-run|--apply]

Dry-run is the default. Select a specific verified Ready revision. The script shifts
100% of ordinary traffic and removes traffic tags. Lockdown restricts ingress to
internal and disables the default URL. Neither action changes IAM bindings.
HELP
}

project= region= service= mode= action= revision=
while (( $# )); do
  case "$1" in
    --apply|--dry-run) [[ -z "$mode" ]] || sw_die 'Specify one execution mode.'; mode=${1#--}; shift ;;
    --project|--region|--service|--to-revision)
      sw_value "$@"
      case "$1" in
        --project) project=$2 ;; --region) region=$2 ;; --service) service=$2 ;;
        --to-revision) [[ -z "$action" ]] || sw_die 'Specify one recovery action.'; action=traffic; revision=$2 ;;
      esac
      shift 2 ;;
    --emergency-lockdown) [[ -z "$action" ]] || sw_die 'Specify one recovery action.'; action=lockdown; shift ;;
    -h|--help) usage; exit 0 ;;
    *) sw_die 'Unknown rollback option. See --help.' ;;
  esac
done
mode=${mode:-dry-run}
sw_target "$project" "$region" "$service"
sw_no_keys
target=(--project="$project" --region="$region")
case "$action" in
  traffic)
    [[ "$revision" == "$service-"* && "$revision" =~ ^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$ ]] || sw_die 'Use an exact revision name for this service.'
    args=(run services update-traffic "$service" "${target[@]}" --to-revisions="$revision=100" --clear-tags)
    if [[ "$mode" == apply ]]; then
      sw_require gcloud
      sw_require python3
      sw_private_service "$service" "${target[@]}"
      host=$(sw_gcloud run services describe "$service" "${target[@]}" --format=json | \
        python3 "$DIR/guard.py" service "$service" '' '')
      sw_gcloud run revisions describe "$revision" "${target[@]}" --format=json | \
        python3 "$DIR/guard.py" revision "$service" "$revision" "$project" "$host"
    fi ;;
  lockdown) args=(run services update "$service" "${target[@]}" --ingress=internal --no-default-url) ;;
  *) sw_die 'Specify an explicit revision or emergency lockdown.' ;;
esac
if [[ "$mode" == apply ]]; then sw_require gcloud; fi
sw_run "$mode" "${args[@]}"
