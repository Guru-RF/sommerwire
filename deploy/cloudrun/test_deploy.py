"""Offline script tests. All cloud reads and apply commands go to a fake CLI."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch


HERE = Path(__file__).resolve().parent
PROJECT = 'sommerwire-preview'
REGION = 'europe-west1'
SERVICE = 'sommerwire-mcp-canary'
HOST = 'sommerwire-mcp-canary-abcd.a.run.app'
REVISION = SERVICE + '-00002-abc'
IMAGE = f'{REGION}-docker.pkg.dev/{PROJECT}/mcp/sommerwire@sha256:' + 'a' * 64
ACCOUNT = f'sommerwire-mcp-rt@{PROJECT}.iam.gserviceaccount.com'
TARGET = ['--project', PROJECT, '--region', REGION]
DEPLOY = [*TARGET, '--image', IMAGE, '--service-account', ACCOUNT]
ROLLBACK = [*TARGET, '--service', SERVICE]

FAKE = '''#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
assert args.pop(0) == '--quiet'
assert os.environ['CLOUDSDK_CORE_LOG_HTTP'] == 'false'
assert os.environ['CLOUDSDK_CORE_DISABLE_PROMPTS'] == 'true'
assert '--project=' + os.environ['FAKE_PROJECT'] in args
if args[0] == 'run':
    assert '--region=' + os.environ['FAKE_REGION'] in args
with open(os.environ['FAKE_LOG'], 'a', encoding='utf-8') as log:
    print(json.dumps(args), file=log)
key = ' '.join(args[:3] if args[0] == 'run' and args[1] != 'deploy' else args[:2])
fixtures = json.loads(os.environ['FAKE_FIXTURES'])
if key in fixtures:
    print(json.dumps(fixtures[key]))
else:
    sys.exit(9)
'''


class Guardrails(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        folder = Path(directory.name)
        gcloud = folder / 'gcloud'
        gcloud.write_text(FAKE)
        gcloud.chmod(0o755)
        self.log = folder / 'log'
        self.env = {'PATH': f'{folder}:/usr/bin:/bin', 'FAKE_PROJECT': PROJECT, 'FAKE_REGION': REGION,
                    'FAKE_LOG': str(self.log)}
        container = {'image': IMAGE, 'env': [{'name': name, 'value': value} for name, value in {
            'SOMMERWIRE_MCP_BIND': '0.0.0.0', 'SOMMERWIRE_MCP_ACCESS': 'private-preview',
            'SOMMERWIRE_MCP_PROXY_HOST': HOST,
        }.items()]}
        spec = {'serviceAccountName': ACCOUNT, 'containers': [container]}
        self.service = {'metadata': {'name': SERVICE, 'annotations': {}}, 'spec': {'template': {'spec': spec}},
                        'status': {'url': f'https://{HOST}'}}
        self.revision = {'metadata': {'name': REVISION, 'labels': {'serving.knative.dev/service': SERVICE}}, 'spec': spec,
                         'status': {'conditions': [{'type': 'Ready', 'status': 'True'}]}}
        self.fixtures = {'projects describe': {}, 'iam service-accounts': {}, 'artifacts docker': {},
                         'run services list': [], 'run services describe': self.service, 'run services get-iam-policy': {},
                         'run revisions describe': self.revision, 'run deploy': {}, 'run services update-traffic': {},
                         'run services update': {}}

    def run_script(self, filename, args, expected=0, input_text=None, **env):
        self.log.unlink(missing_ok=True)
        invocation = subprocess.run([str(HERE / filename), *args], capture_output=True, text=True,
                                    cwd=HERE, input=input_text, timeout=10,
                                    env={**self.env, **env, 'FAKE_FIXTURES': json.dumps(self.fixtures)})
        self.assertEqual(invocation.returncode, expected, invocation.stdout + invocation.stderr)
        self.calls = [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []
        return invocation.stdout + invocation.stderr

    def assert_no_writes(self):
        self.assertFalse(any(args[:2] == ['run', 'deploy'] or args[:3] in
                             (['run', 'services', 'update'], ['run', 'services', 'update-traffic']) for args in self.calls))

    def test_dry_run_targets_and_private_profiles(self):
        create = self.run_script('deploy.sh', [*DEPLOY, '--create'])
        self.assertIn('--invoker-iam-check', create)
        self.assertNotIn('--no-traffic', create)
        self.assertIn('httpGet.path=/healthz', create)
        self.assertNotIn('SOMMERWIRE_MCP_PROXY_HOST', create)
        stage = self.run_script('deploy.sh', [*DEPLOY, '--proxy-host', HOST])
        self.assertIn('--no-traffic', stage)
        self.assertIn('--invoker-iam-check', stage)
        self.assertNotIn('iam-policy-binding', create + stage)
        self.assertNotIn('--set-custom-audiences', create + stage)
        self.assertFalse(self.calls)
        self.run_script('check.sh', ['--mode', 'preflight', *TARGET], expected=0)
        self.assertFalse(self.calls)

    def test_refuse_unsafe_flags_and_target(self):
        for args in ([*DEPLOY[2:], '--create'], [*DEPLOY[:2], *DEPLOY[4:], '--create'],
                     [*DEPLOY, '--apply', '--dry-run', '--create'], [*DEPLOY, '--create', '--profile', 'lb-public'],
                     [*DEPLOY[:5], IMAGE.split('@')[0] + ':test', *DEPLOY[6:], '--create'],
                     [*DEPLOY, '--profile', 'lb-private'], [*DEPLOY, '--profile', 'public-edge'],
                     [*DEPLOY, '--profile', 'public-native', '--proxy-host', HOST],
                     [*DEPLOY, '--proxy-host', '*.run.app'], DEPLOY, ['--project']):
            with self.subTest(args=args):
                self.run_script('deploy.sh', args, expected=1)
                self.assertFalse(self.calls)
        result = self.run_script('deploy.sh', [*DEPLOY, '--create'], expected=1,
                                 CLOUDSDK_AUTH_ACCESS_TOKEN='fake-token-value')
        self.assertNotIn('fake-token-value', result)
        self.assertFalse(self.calls)

    def test_create_only_if_absent_and_preflight_succeeds(self):
        self.run_script('deploy.sh', [*DEPLOY, '--create', '--apply'])
        self.assertEqual(self.calls[-1][:3], ['run', 'deploy', SERVICE])
        with patch.dict(self.fixtures, {'run services list': [self.service]}):
            self.run_script('deploy.sh', [*DEPLOY, '--create', '--apply'], expected=1)
            self.assert_no_writes()
        with patch.dict(self.fixtures):
            del self.fixtures['projects describe']
            self.run_script('deploy.sh', [*DEPLOY, '--create', '--apply'], expected=9)
            self.assert_no_writes()

    def test_live_preflight_only_issues_inventory_reads(self):
        reads = {'services list': [], 'beta run': []}
        with patch.dict(self.fixtures, reads):
            self.run_script('check.sh', ['--mode', 'preflight', *TARGET, '--live'])
        self.assertEqual([tuple(call[:2]) for call in self.calls],
                         [('projects', 'describe'), ('services', 'list'), ('run', 'services'), ('beta', 'run')])
        self.run_script('check.sh', ['--mode', 'preflight', *TARGET, '--ip-name', 'preview-ip'], expected=1)
        self.assertFalse(self.calls)

    def test_stage_only_into_verified_private_service(self):
        args = [*DEPLOY, '--proxy-host', HOST, '--apply']
        self.run_script('deploy.sh', args)
        self.assertIn('--no-traffic', self.calls[-1])
        self.assertIn('SOMMERWIRE_MCP_PROXY_HOST=' + HOST, ' '.join(self.calls[-1]))
        with patch.dict(self.fixtures, {'run services get-iam-policy': {'bindings': [{'members': ['allUsers']}]}}):
            self.run_script('deploy.sh', args, expected=1)
            self.assert_no_writes()
        with patch.dict(self.service['metadata']['annotations'], {'run.googleapis.com/invoker-iam-disabled': 'true'}):
            self.run_script('deploy.sh', args, expected=1)
            self.assert_no_writes()
        self.run_script('deploy.sh', [*DEPLOY, '--proxy-host', 'other.a.run.app', '--apply'], expected=1)
        self.assert_no_writes()
        with patch.dict(self.service['metadata']['annotations'], {
                'run.googleapis.com/ingress': 'internal-and-cloud-load-balancing',
                'run.googleapis.com/default-url-disabled': 'true'}):
            self.run_script('deploy.sh', args, expected=1)
            self.assert_no_writes()

    def test_rollback_exact_ready_service_revision(self):
        args = [*ROLLBACK, '--to-revision', REVISION]
        self.assertIn('--to-revisions=' + REVISION + '=100', self.run_script('rollback.sh', args))
        self.assertFalse(self.calls)
        self.run_script('rollback.sh', [*args, '--apply'])
        self.assertIn('--clear-tags', self.calls[-1])
        self.assertEqual(self.calls[-1][:3], ['run', 'services', 'update-traffic'])
        with patch.dict(self.revision['status'], {'conditions': [{'type': 'Ready', 'status': 'False'}]}):
            self.run_script('rollback.sh', [*args, '--apply'], expected=1)
            self.assert_no_writes()
        with patch.dict(self.revision['metadata']['labels'], {'serving.knative.dev/service': 'other-service'}):
            self.run_script('rollback.sh', [*args, '--apply'], expected=1)
            self.assert_no_writes()
        with patch.dict(self.revision['spec']['containers'][0], {'env': []}):
            self.run_script('rollback.sh', [*args, '--apply'], expected=1)
            self.assert_no_writes()
        self.run_script('rollback.sh', [*ROLLBACK, '--to-revision', 'LATEST', '--apply'], expected=1)
        self.assertFalse(self.calls)

    def test_lockdown_changes_only_ingress_and_default_url(self):
        args = [*ROLLBACK, '--emergency-lockdown']
        self.assertIn('--ingress=internal --no-default-url', self.run_script('rollback.sh', args))
        self.assertFalse(self.calls)
        self.run_script('rollback.sh', [*args, '--apply'])
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.calls[0][-2:], ['--ingress=internal', '--no-default-url'])
        self.run_script('rollback.sh', [*args, '--to-revision', REVISION], expected=1)
        self.assertFalse(self.calls)

    def test_smoke_refuses_removed_load_balancer_options(self):
        for args in (['--public-edge', '--url', 'https://mcp.sommerwire.app'],
                     ['--public-native', '--url', 'https://mcp.sommerwire.app', '--resolve-ip', '192.0.2.1'],
                     ['--public-native', '--url', 'https://mcp.sommerwire.app/mcp'],
                     ['--public-native', '--url', 'https://example.invalid']):
            with self.subTest(args=args):
                self.assertIn('Smoke test failed.', self.run_script('check.sh', ['--mode', 'smoke', *args], expected=1))

    def test_smoke_refuses_unapproved_token_destinations(self):
        for url in ('http://127.0.0.1:8080', 'https://example.invalid', 'https://mcp.sommerwire.app/?key=value'):
            result = self.run_script('check.sh', ['--mode', 'smoke', '--url', url, '--auth-stdin'],
                                     expected=1, input_text='dummy.secret.token\n', NODE_DEBUG='http,tls')
            self.assertNotIn('dummy.secret.token', result)
        result = self.run_script('check.sh', ['--mode', 'smoke', '--url', 'https://mcp.sommerwire.app', '--auth-stdin'],
                                 expected=1, input_text='invalid credential value\n')
        self.assertNotIn('invalid credential value', result)


if __name__ == '__main__':
    unittest.main(verbosity=2)
