"""Offline public-native release tests. Every gcloud call is intercepted."""
import copy
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
PROJECT, REGION, SERVICE = 'customer-mol', 'europe-west1', 'sommerwire-mcp'
PREVIOUS, REVISION = SERVICE + '-00001-2x8', SERVICE + '-00003-nat'
ACCOUNT = f'sommerwire-mcp-runtime@{PROJECT}.iam.gserviceaccount.com'
IMAGE = f'{REGION}-docker.pkg.dev/{PROJECT}/rfguru/sommerwire-mcp@sha256:' + 'c' * 64
TARGET = ['--project', PROJECT, '--region', REGION]
STAGE = [*TARGET, '--profile', 'public-native', '--image', IMAGE, '--service-account', ACCOUNT]
PUBLISH = [*TARGET, '--publish', '--image', IMAGE, '--service-account', ACCOUNT, '--previous', PREVIOUS, '--revision', REVISION]

FAKE_GCLOUD = '''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
assert args.pop(0) == '--quiet'
assert '--project=customer-mol' in args
assert os.environ['CLOUDSDK_CORE_LOG_HTTP'] == 'false'
assert os.environ['CLOUDSDK_CORE_DISABLE_PROMPTS'] == 'true'
with open(os.environ['FAKE_LOG'], 'a') as log:
    print(json.dumps(args), file=log)
fixtures = json.loads(os.environ['FAKE_FIXTURES'])
state_file = Path(os.environ['FAKE_STATE'])
state = json.loads(state_file.read_text()) if state_file.exists() else {}
key = ' '.join(args[:3])
if key == 'run services update-traffic':
    assert args[3] == 'sommerwire-mcp' and '--region=europe-west1' in args and '--clear-tags' in args
    state['rev'] = next(a for a in args if a.startswith('--to-revisions=')).split('=')[1]
    state_file.write_text(json.dumps(state))
    sys.exit(0)
if key == 'run services update':
    assert args[3] == 'sommerwire-mcp' and '--region=europe-west1' in args
    if '--no-invoker-iam-check' in args:
        state['invoker_disabled'] = 'true'
    if '--no-default-url' in args:
        state['default_disabled'] = 'true'
    if '--ingress=all' in args:
        state['ingress'] = 'all'
    state_file.write_text(json.dumps(state))
    sys.exit(0)
for candidate in (key, ' '.join(args[:2])):
    if candidate in fixtures:
        res = fixtures[candidate]
        if candidate == 'run services describe':
            if 'rev' in state:
                res['status']['traffic'] = [{'revisionName': state['rev'], 'percent': 100}]
            for ann, sk in (('run.googleapis.com/invoker-iam-disabled', 'invoker_disabled'),
                            ('run.googleapis.com/default-url-disabled', 'default_disabled'),
                            ('run.googleapis.com/ingress', 'ingress')):
                if sk in state:
                    res['metadata']['annotations'][ann] = state[sk]
        print(json.dumps(res))
        sys.exit(0)
sys.exit(9)
'''


class PublicNativeReleaseTests(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        root = Path(td.name)
        gcloud = root / 'gcloud'
        gcloud.write_text(FAKE_GCLOUD)
        gcloud.chmod(0o755)
        self.log = root / 'log'
        self.state = root / 'state'
        self.env = {'PATH': f'{root}:/usr/bin:/bin', 'FAKE_LOG': str(self.log), 'FAKE_STATE': str(self.state)}
        self.fixture = {
            'projects describe': {'projectId': PROJECT, 'projectNumber': '123456789012'},
            'projects get-iam-policy': {'bindings': [{'role': 'roles/owner', 'members': ['user:owner@example.com']}]},
            'iam service-accounts describe': {'email': ACCOUNT, 'disabled': False},
            'iam service-accounts keys': [{'keyType': 'SYSTEM_MANAGED'}],
            'artifacts docker': {'image_summary': {'digest': 'sha256:' + 'c' * 64}},
            'beta run domain-mappings': [{
                'metadata': {'name': 'mcp.sommerwire.app'},
                'spec': {'routeName': SERVICE},
                'status': {
                    'mappedRouteName': SERVICE,
                    'conditions': [
                        {'type': 'DomainRoutable', 'status': 'True'},
                        {'type': 'CertificateProvisioned', 'status': 'Unknown'},
                        {'type': 'Ready', 'status': 'Unknown'},
                    ],
                    'resourceRecords': [{'name': 'mcp', 'type': 'CNAME', 'rrdata': 'ghs.googlehosted.com.'}],
                },
            }],
            'run services get-iam-policy': {'etag': 'ACAB'},
            'run services describe': {
                'metadata': {
                    'name': SERVICE,
                    'annotations': {
                        'run.googleapis.com/ingress': 'all',
                        'run.googleapis.com/default-url-disabled': 'true',
                        'run.googleapis.com/maxScale': '1',
                    },
                },
                'spec': {'template': {'spec': {'serviceAccountName': ACCOUNT, 'containers': [{'image': IMAGE, 'env': [
                    {'name': 'SOMMERWIRE_MCP_BIND', 'value': '0.0.0.0'},
                    {'name': 'SOMMERWIRE_MCP_ACCESS', 'value': 'private-preview'},
                ]}]}}},
                'status': {'url': 'https://sommerwire-mcp-abcd1234-ew.a.run.app',
                           'traffic': [{'revisionName': PREVIOUS, 'percent': 100}]},
            },
            'run revisions describe': {
                'metadata': {'name': REVISION, 'labels': {'serving.knative.dev/service': SERVICE},
                             'annotations': {'autoscaling.knative.dev/maxScale': '1'}},
                'status': {'conditions': [{'type': 'Ready', 'status': 'True'}]},
                'spec': {
                    'serviceAccountName': ACCOUNT,
                    'containerConcurrency': 4,
                    'timeoutSeconds': 30,
                    'containers': [{
                        'image': IMAGE,
                        'ports': [{'containerPort': 8080, 'name': 'http1'}],
                        'env': [
                            {'name': 'SOMMERWIRE_MCP_BIND', 'value': '0.0.0.0'},
                            {'name': 'SOMMERWIRE_MCP_ACCESS', 'value': 'public-native'},
                        ],
                        'resources': {'limits': {'cpu': '1', 'memory': '1Gi'}},
                        'startupProbe': {'httpGet': {'path': '/healthz', 'port': 8080}},
                    }],
                },
            },
            'run deploy': {},
        }

    def run_script(self, args, expected=0, filename='public-native.sh', **env):
        self.log.unlink(missing_ok=True)
        self.state.unlink(missing_ok=True)
        res = subprocess.run([str(HERE / filename), *args], text=True, capture_output=True, timeout=10,
                             env={**self.env, 'FAKE_FIXTURES': json.dumps(self.fixture), **env})
        self.assertEqual(res.returncode, expected, res.stdout + res.stderr)
        self.calls = [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []
        self.writes = [c for c in self.calls if c[:2] == ['run', 'deploy'] or c[:3] in (['run', 'services', 'update-traffic'], ['run', 'services', 'update'])]
        return res.stdout + res.stderr

    def test_stage_public_native_dry_run_and_apply(self):
        plan = self.run_script(STAGE, filename='deploy.sh')
        for arg in ('--no-traffic', '--ingress=all', '--no-default-url', '--max=1',
                    '--concurrency=4', 'SOMMERWIRE_MCP_ACCESS=public-native'):
            self.assertIn(arg, plan)
        self.assertNotIn('--set-custom-audiences', plan)
        # The invoker check is a service setting: staging must neither open nor close the service.
        self.assertNotIn('invoker-iam-check', plan)
        self.assertFalse(self.calls)
        self.run_script([*STAGE, '--apply'], filename='deploy.sh')
        self.assertEqual(self.writes[-1][:3], ['run', 'deploy', SERVICE])
        self.assertFalse(any('invoker-iam-check' in arg for arg in self.writes[-1]))

    def test_stage_next_revision_keeps_live_public_service_open(self):
        live = self.fixture['run services describe']
        live['metadata']['annotations']['run.googleapis.com/invoker-iam-disabled'] = 'true'
        live['status']['traffic'] = [{'revisionName': REVISION, 'percent': 100}]
        self.run_script([*STAGE, '--apply'], filename='deploy.sh')
        self.assertEqual(len(self.writes), 1)
        deploy = self.writes[0]
        self.assertEqual(deploy[:3], ['run', 'deploy', SERVICE])
        self.assertIn('--no-traffic', deploy)
        self.assertFalse(any('invoker-iam-check' in arg for arg in deploy))
        self.assertNotIn('--create', deploy)

    def test_stage_refuses_profiles_outside_the_public_target(self):
        for args in ([*STAGE[:1], 'other-project', *STAGE[2:]], [*STAGE, '--service', 'other-service'], [*STAGE, '--create']):
            with self.subTest(args=args):
                self.run_script(args, expected=1, filename='deploy.sh')
                self.assertFalse(self.calls)

    def test_publish_verifies_shifts_opens_and_reads_back(self):
        dry = self.run_script(PUBLISH)
        self.assertIn('--no-invoker-iam-check', dry)
        self.assertIn('--ingress=all', dry)
        self.assertIn('--no-default-url', dry)
        self.assertFalse(self.calls)

        out = json.loads(self.run_script([*PUBLISH, '--apply']))
        self.assertEqual(out['servingRevision'], REVISION)
        self.assertEqual(out['defaultUrlDisabled'], 'true')
        self.assertEqual(out['invokerIamDisabled'], 'true')
        self.assertEqual([w[2] for w in self.writes], ['update-traffic', 'update'])

    def test_refuses_unsafe_sa_mapping_or_revision(self):
        base = copy.deepcopy(self.fixture)
        bad_cases = [
            ('iam service-accounts keys', [{'keyType': 'USER_MANAGED'}]),
            ('projects get-iam-policy', {'bindings': [{'role': 'roles/viewer', 'members': ['serviceAccount:' + ACCOUNT]}]}),
            ('beta run domain-mappings', []),
            ('run services get-iam-policy', {'bindings': [{'members': ['allUsers']}]}),
        ]
        for key, val in bad_cases:
            with self.subTest(key=key):
                self.fixture = copy.deepcopy(base)
                self.fixture[key] = val
                self.run_script([*PUBLISH, '--apply'], expected=1)
                self.assertFalse(self.writes)
        self.fixture = copy.deepcopy(base)
        self.fixture['run revisions describe']['spec']['containers'][0]['env'][1]['value'] = 'private-preview'
        self.run_script([*PUBLISH, '--apply'], expected=1)
        self.assertFalse(self.writes)

    def test_shutdown_locks_down_service(self):
        plan = self.run_script([*TARGET, '--shutdown'])
        self.assertIn('--invoker-iam-check --ingress=internal --no-default-url', plan)
        self.assertFalse(self.calls)
        self.run_script([*TARGET, '--shutdown', '--apply'])
        self.assertEqual(len(self.writes), 1)


if __name__ == '__main__':
    unittest.main(verbosity=2)
