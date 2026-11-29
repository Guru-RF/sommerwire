"""Guarded verification, activation, and post-write readback for native Cloud Run public launch."""
import json
import os
import re
import subprocess
import sys

PROJECT, REGION, SERVICE = 'customer-mol', 'europe-west1', 'sommerwire-mcp'
DOMAIN = 'mcp.sommerwire.app'


class GateError(Exception):
    pass


def check(condition, message):
    if not condition:
        raise GateError(message)


def gcloud(*args, read=False):
    command = ['gcloud', '--quiet', *args, '--project=' + PROJECT]
    if read:
        command += ['--format=json']
    result = subprocess.run(
        command,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env={**os.environ, 'CLOUDSDK_CORE_LOG_HTTP': 'false', 'CLOUDSDK_CORE_DISABLE_PROMPTS': 'true'},
        text=True,
        timeout=240,
    )
    check(result.returncode == 0, 'Cloud Run or IAM command failed: ' + ' '.join(args[:3]))
    return json.loads(result.stdout) if read else None


def verify_domain_mapping():
    mappings = gcloud('beta', 'run', 'domain-mappings', 'list', '--region=' + REGION, read=True)
    owned = [m for m in mappings if m.get('spec', {}).get('routeName') == SERVICE or m.get('metadata', {}).get('name') == DOMAIN]
    check(len(owned) == 1, 'Expected exactly one native domain mapping for mcp.sommerwire.app -> sommerwire-mcp.')
    mapping = owned[0]
    check(mapping.get('metadata', {}).get('name') == DOMAIN and
          mapping.get('spec', {}).get('routeName') == SERVICE and
          mapping.get('status', {}).get('mappedRouteName') == SERVICE,
          'Native domain mapping does not route mcp.sommerwire.app exclusively to sommerwire-mcp.')
    conditions = {c.get('type'): c.get('status') for c in mapping.get('status', {}).get('conditions', [])}
    check(conditions.get('DomainRoutable') == 'True', 'Native domain mapping is not DomainRoutable=True.')
    return {
        'domain': DOMAIN,
        'ready': conditions.get('Ready'),
        'certificateProvisioned': conditions.get('CertificateProvisioned'),
        'domainRoutable': conditions.get('DomainRoutable'),
        'resourceRecords': mapping.get('status', {}).get('resourceRecords', []),
    }


def verify_runtime_sa(account):
    sa = gcloud('iam', 'service-accounts', 'describe', account, read=True)
    check(sa.get('email') == account and not sa.get('disabled'), 'Runtime service account is missing or disabled.')
    keys = gcloud('iam', 'service-accounts', 'keys', 'list', '--iam-account=' + account, read=True)
    check(all(k.get('keyType') == 'SYSTEM_MANAGED' for k in keys),
          'Refusing runtime service account with user-managed keys.')
    proj_policy = gcloud('projects', 'get-iam-policy', PROJECT, read=True)
    member = 'serviceAccount:' + account
    check(not any(member in b.get('members', []) for b in proj_policy.get('bindings', [])),
          'Refusing runtime service account with project-level IAM role bindings.')


def verify_revision(name, image, account):
    revision = gcloud('run', 'revisions', 'describe', name, '--region=' + REGION, read=True)
    metadata = revision['metadata']
    annotations = metadata.get('annotations', {})
    check(metadata['name'] == name and metadata['labels'].get('serving.knative.dev/service') == SERVICE and
          any(c.get('type') == 'Ready' and c.get('status') == 'True' for c in revision['status']['conditions']),
          'The named revision is not a Ready revision of sommerwire-mcp.')
    spec = revision['spec']
    containers = spec['containers']
    check(len(containers) == 1 and not spec.get('volumes') and spec.get('serviceAccountName') == account and
          spec.get('containerConcurrency') == 4 and spec.get('timeoutSeconds') == 30 and
          annotations.get('run.googleapis.com/cpu-throttling', 'true') == 'true' and
          annotations.get('autoscaling.knative.dev/minScale', '0') == '0' and
          annotations.get('autoscaling.knative.dev/maxScale') == '1',
          'The public-native revision does not use the approved account, limits and single unmounted container.')
    container, = containers
    ports = container.get('ports', [])
    check(container.get('image') == image and not any(container.get(k) for k in ('command', 'args', 'volumeMounts')) and
          container.get('env') == [{'name': 'SOMMERWIRE_MCP_BIND', 'value': '0.0.0.0'},
                                   {'name': 'SOMMERWIRE_MCP_ACCESS', 'value': 'public-native'}] and
          len(ports) == 1 and ports[0].get('containerPort') == 8080 and ports[0].get('name') in (None, 'http1') and
          container.get('resources', {}).get('limits', {}).get('cpu') in ('1', '1000m') and
          container.get('resources', {}).get('limits', {}).get('memory') in ('1Gi', '1024Mi') and
          container.get('startupProbe', {}).get('httpGet', {}).get('path') == '/healthz' and
          container.get('startupProbe', {}).get('httpGet', {}).get('port') == 8080,
          'The deployed revision does not match the expected image, public-native env, HTTP/1 port and health probe.')


def read_service():
    status = gcloud('run', 'services', 'describe', SERVICE, '--region=' + REGION, read=True)
    policy = gcloud('run', 'services', 'get-iam-policy', SERVICE, '--region=' + REGION, read=True)
    check(not any(member in ('allUsers', 'allAuthenticatedUsers') for binding in policy.get('bindings', [])
                  for member in binding.get('members', [])), 'The service has a broad IAM policy binding.')
    return status


def single_revision(traffic, name, clear_tags=False):
    active = [target for target in traffic if target.get('percent', 0) > 0]
    return (len(active) == 1 and active[0].get('percent') == 100 and active[0].get('revisionName') == name and
            (not clear_tags or not any(target.get('tag') for target in traffic)))


def main():
    revision, previous, image, account = sys.argv[1:]
    check(bool(re.fullmatch(r'sommerwire-mcp-[a-z0-9-]+', revision)) and
          bool(re.fullmatch(r'sommerwire-mcp-[a-z0-9-]+', previous)) and revision != previous,
          'Specify distinct exact revisions of sommerwire-mcp.')
    check(bool(re.fullmatch(r'europe-west1-docker\.pkg\.dev/customer-mol/rfguru/[a-z0-9._/-]+@sha256:[a-f0-9]{64}', image)) and
          bool(re.fullmatch(r'[a-z][a-z0-9-]{4,28}[a-z0-9]@customer-mol\.iam\.gserviceaccount\.com', account)),
          'Use the approved rfguru digest and dedicated identity from customer-mol.')
    check(not any(os.getenv(key) for key in ('GOOGLE_APPLICATION_CREDENTIALS', 'CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE',
                                             'CLOUDSDK_AUTH_ACCESS_TOKEN_FILE', 'CLOUDSDK_AUTH_ACCESS_TOKEN')),
          'Credential overrides are forbidden.')

    project = gcloud('projects', 'describe', PROJECT, read=True)
    project_number = str(project.get('projectNumber', ''))
    check(project.get('projectId') == PROJECT and project_number.isascii() and project_number.isdecimal(),
          'Destination project identity could not be verified.')

    mapping_info = verify_domain_mapping()
    verify_runtime_sa(account)
    verify_revision(revision, image, account)

    before = read_service()
    annotations = before.get('metadata', {}).get('annotations', {})
    check(before.get('metadata', {}).get('name') == SERVICE and
          annotations.get('run.googleapis.com/ingress', 'all') == 'all' and
          annotations.get('run.googleapis.com/maxScale') == '1' and
          annotations.get('run.googleapis.com/minScale', '0') == '0',
          'Expected sommerwire-mcp with ingress=all and maxScale=1 before native activation.')
    traffic = before.get('status', {}).get('traffic', [])
    check(single_revision(traffic, previous) or single_revision(traffic, revision, clear_tags=True),
          'Traffic differs from the expected prior revision or an interrupted activation.')

    if not single_revision(traffic, revision, clear_tags=True):
        gcloud('run', 'services', 'update-traffic', SERVICE, '--region=' + REGION,
               f'--to-revisions={revision}=100', '--clear-tags')

    mid = read_service()
    check(single_revision(mid.get('status', {}).get('traffic', []), revision, clear_tags=True),
          'Traffic did not converge exclusively to the verified public-native revision.')

    gcloud('run', 'services', 'update', SERVICE, '--region=' + REGION,
           '--no-invoker-iam-check', '--ingress=all', '--no-default-url')

    after = read_service()
    post_ann = after.get('metadata', {}).get('annotations', {})
    post_traffic = after.get('status', {}).get('traffic', [])
    check(post_ann.get('run.googleapis.com/ingress') == 'all' and
          post_ann.get('run.googleapis.com/default-url-disabled') == 'true' and
          post_ann.get('run.googleapis.com/invoker-iam-disabled') == 'true' and
          post_ann.get('run.googleapis.com/maxScale') == '1' and
          single_revision(post_traffic, revision, clear_tags=True),
          'Post-write readback failed to confirm ingress=all, default-url-disabled=true, invoker-iam-disabled=true, and 100% traffic.')

    summary = {
        'service': SERVICE,
        'project': PROJECT,
        'projectNumber': project_number,
        'region': REGION,
        'servingRevision': revision,
        'ingress': post_ann.get('run.googleapis.com/ingress'),
        'defaultUrlDisabled': post_ann.get('run.googleapis.com/default-url-disabled'),
        'invokerIamDisabled': post_ann.get('run.googleapis.com/invoker-iam-disabled'),
        'maxScale': post_ann.get('run.googleapis.com/maxScale'),
        'domainMapping': mapping_info,
    }
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    try:
        main()
    except GateError as error:
        sys.exit(f'Public native gate refused: {error}')
    except (KeyError, TypeError, ValueError, OSError, subprocess.TimeoutExpired):
        sys.exit('Public native gate refused: required inventory is missing or malformed.')
