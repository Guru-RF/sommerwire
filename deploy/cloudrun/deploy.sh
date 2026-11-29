#!/usr/bin/env bash
set -euo pipefail
set +x
DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=deploy/cloudrun/lib.sh
source "$DIR/lib.sh"

usage() {
  cat <<'HELP'
Usage: deploy.sh --project ID --region REGION --image IMAGE@sha256:DIGEST
                 --service-account EMAIL [--profile canary|public-native]
                 [--service NAME] [--proxy-host HOST] [--create] [--dry-run|--apply]

Dry-run is the default. Existing services receive a staged revision with no traffic.
Use --create only for a new private service. New services receive their first revision.
Canary uses the authenticated run.app URL. Only canary accepts one exact --proxy-host.
public-native stages the native custom-domain runtime with no traffic and leaves the
service's invoker check as it is: a private service stays private and the live public
service keeps serving its current revision. Use public-native.sh for activation.
HELP
}

mode= project= region= image= account= service= proxy= profile=canary create=false
while (( $# )); do
  case "$1" in
    --apply|--dry-run) [[ -z "$mode" ]] || sw_die 'Specify one execution mode.'; mode=${1#--}; shift ;;
    --project|--region|--image|--service-account|--profile|--service|--proxy-host)
      sw_value "$@"
      case "$1" in
        --project) project=$2 ;; --region) region=$2 ;; --image) image=$2 ;;
        --service-account) account=$2 ;; --profile) profile=$2 ;;
        --service) service=$2 ;; --proxy-host) proxy=$2 ;;
      esac
      shift 2 ;;
    --create) create=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) sw_die 'Unknown deployment option. See --help.' ;;
  esac
done
mode=${mode:-dry-run}
case "$profile" in
  canary) service=${service:-sommerwire-mcp-canary}; ingress=all; default_url=true ;;
  public-native) service=${service:-sommerwire-mcp}; ingress=all; default_url=false ;;
  *) sw_die 'Select canary or public-native.' ;;
esac
sw_target "$project" "$region" "$service"
sw_no_keys
[[ "$image" =~ ^[a-z0-9-]+-docker\.pkg\.dev/$project/[a-z0-9_-]+/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$ ]] ||
  sw_die 'Use a digest-pinned Artifact Registry image in the explicit project.'
[[ "$account" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]@$project\.iam\.gserviceaccount\.com$ ]] ||
  sw_die 'Use an explicit dedicated runtime service account in the target project.'
access=private-preview
concurrency=8
max_instances=2
invoker=(--invoker-iam-check)
if [[ "$profile" == public-native ]]; then
  sw_public_target "$project" "$region" "$service"
  [[ "$create" == false ]] || sw_die 'Public staging requires the existing service.'
  [[ "$image" == "$region-docker.pkg.dev/$project/rfguru/"* ]] || sw_die 'Use the rfguru repository for public staging.'
  # The invoker check is a service setting, not a revision setting. Leave it unchanged so staging
  # never closes the live public endpoint; public-native.sh performs the guarded activation.
  invoker=()
  access=$profile
  concurrency=4
  max_instances=1
fi
if [[ -n "$proxy" ]]; then
  [[ "$profile" == canary ]] || sw_die 'Non-canary profiles must preserve the canonical Host.'
  [[ "$create" == false ]] || sw_die 'Discover the direct Host after canary creation.'
  sw_proxy_host "$proxy"
fi
if [[ "$profile" == canary && "$create" == false && -z "$proxy" ]]; then
  sw_die 'Canary updates require the exact --proxy-host reported by Cloud Run.'
fi
sw_bundle "$DIR/../.."

target=(--project="$project" --region="$region")
env_vars=SOMMERWIRE_MCP_BIND=0.0.0.0,SOMMERWIRE_MCP_ACCESS=$access
if [[ -n "$proxy" ]]; then env_vars+=,SOMMERWIRE_MCP_PROXY_HOST=$proxy; fi
args=(run deploy "$service" "${target[@]}" --image="$image" --service-account="$account"
  "${invoker[@]}" --ingress="$ingress" --port="$SW_PORT" --no-use-http2 --no-session-affinity
  --concurrency="$concurrency" --timeout=30 --cpu=1 --memory=1Gi --execution-environment=gen2 --min=0 --max="$max_instances"
  --startup-probe="httpGet.path=/healthz,httpGet.port=$SW_PORT,periodSeconds=5,timeoutSeconds=2,failureThreshold=6"
  --set-env-vars="$env_vars")
if [[ "$default_url" == false ]]; then args+=(--no-default-url); fi
if [[ "$profile" == public-native ]]; then
  args+=(--min-instances=0 --max-instances=1 --cpu-throttling --no-cpu-boost)
fi
if [[ "$create" == false ]]; then args+=(--no-traffic); fi

if [[ "$mode" == apply ]]; then
  sw_require gcloud
  sw_require python3
  sw_gcloud projects describe "$project" --project="$project" --format='value(projectId)' >/dev/null
  sw_gcloud iam service-accounts describe "$account" --project="$project" --format='value(email)' >/dev/null
  sw_gcloud artifacts docker images describe "$image" --project="$project" --format='value(image_summary.digest)' >/dev/null
  if [[ "$create" == true ]]; then
    sw_gcloud run services list "${target[@]}" --filter="metadata.name=$service" --format=json | python3 -c '
import json, sys
services = json.load(sys.stdin)
if not isinstance(services, list) or services:
    sys.exit("Refusing --create because the service already exists or inventory is unverified.")'
  else
    sw_private_service "$service" "${target[@]}"
    sw_gcloud run services describe "$service" "${target[@]}" --format=json | \
      python3 "$DIR/guard.py" service "$service" "$profile" "$proxy"
  fi
fi
sw_run "$mode" "${args[@]}"
