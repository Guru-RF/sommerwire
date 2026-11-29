"""Validate Cloud Run describe output without printing the resource or its env."""
import json
import re
import sys
from urllib.parse import urlsplit


def require(condition, message):
    if not condition:
        sys.exit(message)


kind, service, *options = sys.argv[1:]
resource = json.load(sys.stdin)
metadata = resource.get('metadata', {})
annotations = metadata.get('annotations', {})
spec = resource.get('spec', {})
if kind == 'service':
    profile, proxy = options
    require(metadata.get('name') == service, 'Unexpected service returned by Cloud Run.')
    invoker_disabled = annotations.get('run.googleapis.com/invoker-iam-disabled', 'false')
    ingress = annotations.get('run.googleapis.com/ingress', 'all')
    default_disabled = annotations.get('run.googleapis.com/default-url-disabled', 'false')
    matches_canary = ingress == 'all' and default_disabled == 'false' and invoker_disabled == 'false'
    matches_native_stage = ingress == 'all' and default_disabled in ('false', 'true') and invoker_disabled in ('false', 'true')
    if profile == 'public-native':
        require(matches_native_stage, 'Existing service ingress is incompatible with public-native staging.')
    else:
        require(invoker_disabled == 'false', 'Refusing a service with the invoker check disabled or unverified.')
        require(profile in ('', 'canary') and matches_canary,
                'Existing service ingress does not match the private canary profile.')
    direct_host = urlsplit(resource.get('status', {}).get('url', '')).hostname
    if proxy:
        require(proxy == direct_host,
                'Proxy Host must match the canary service URL reported by Cloud Run.')
    spec = spec.get('template', {}).get('spec', {})
else:
    revision, project, expected_host = options
    require(metadata.get('name') == revision and metadata.get('labels', {}).get('serving.knative.dev/service') == service,
            'Revision ownership could not be verified.')
    ready = any(c.get('type') == 'Ready' and c.get('status') == 'True'
                for c in resource.get('status', {}).get('conditions', []))
    require(ready, 'Refusing a revision that is not Ready.')

containers = spec.get('containers', [])
require(len(containers) == 1 and not spec.get('volumes'), 'Expected a single container without mounted volumes.')
container, = containers
require(not any(container.get(k) for k in ('volumeMounts', 'command', 'args')) and
        all('valueFrom' not in entry for entry in container.get('env', [])),
        'The existing template uses a process override, mounted volume or secret injection.')
if kind == 'revision':
    env = {entry['name']: entry.get('value') for entry in container.get('env', [])}
    expected_env = {'SOMMERWIRE_MCP_BIND': '0.0.0.0', 'SOMMERWIRE_MCP_ACCESS': 'private-preview'}
    if expected_host != '-':
        expected_env['SOMMERWIRE_MCP_PROXY_HOST'] = expected_host
    require(env == expected_env,
            'The revision lacks the private-preview runtime configuration.')
    image_prefix = rf'[a-z0-9-]+-docker\.pkg\.dev/{re.escape(project)}/'
    require(re.fullmatch(image_prefix + r'[a-z0-9_-]+/[a-z0-9._/-]+@sha256:[a-f0-9]{64}', container.get('image', '')),
            'The revision does not target a digest in the explicit project.')
    require(re.fullmatch(r'[a-z][a-z0-9-]{4,28}[a-z0-9]@' + re.escape(project) + r'\.iam\.gserviceaccount\.com',
                         spec.get('serviceAccountName', '')),
            'The revision does not use a dedicated identity in the explicit project.')
elif not profile:
    # Rollback checks the revision's Host contract against the canary's direct hostname.
    require(re.fullmatch(r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+run\.app', direct_host or ''),
            'The canary has no verified direct hostname.')
    print(direct_host)
