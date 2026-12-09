# Sommerwire MCP on Cloud Run

The public endpoint is `https://mcp.sommerwire.app/mcp`: stateless Streamable HTTP, no login. It is served by Cloud
Run service `sommerwire-mcp` in project `customer-mol`, region `europe-west1`, through Cloud Run's native custom
domain mapping. Google manages the certificate. There is no load balancer, static IP or manual ACME. DNS for
`mcp.sommerwire.app` is a single `CNAME ghs.googlehosted.com.` at the authoritative zone. The apex and `www` are
separate and must not be touched.

Every script defaults to dry-run. Applying anything, publishing an image and changing DNS each need separate
authorization. The scripts never read credentials. They refuse credential-file and access-token overrides and use
the locally authenticated gcloud CLI.

## Runtime profile (`SOMMERWIRE_MCP_ACCESS=public-native`)

- **Authority.** Accepts only `Host: mcp.sommerwire.app` (or `:443`), an absent Origin or `https://mcp.sommerwire.app`,
  and `POST /mcp` without a query string. Forbids `SOMMERWIRE_MCP_PROXY_HOST`. Hides `/healthz` (`404`) on the
  canonical Host while answering `200 ok` to Cloud Run's internal startup probe.
- **Admission and solver bounds.** A pre-parse token bucket (burst 8, refill 1/s, `429` with `Retry-After: 1`), at most
  4 active MCP requests (`503`), a 1 MiB body (5 s to receive, 25 s exchange deadline), bounded JSON (24 levels,
  48,000 values) and one solve worker per instance (15 s, 192 MiB old-generation heap, 4 burst solves refilling one
  per 5 s). The full table is in [mcp/README.md](../../mcp/README.md#http-limits).
- **Service settings** (set by `deploy.sh --profile public-native` and checked by `public-native.py`): `--min=0 --max=1`,
  `--min-instances=0 --max-instances=1`, `--concurrency=4`, `--cpu=1 --memory=1Gi --timeout=30`, `--cpu-throttling
  --no-cpu-boost`, HTTP/1.1 on port 8080, `--ingress=all`, `--no-default-url` and, once published,
  `--no-invoker-iam-check`. No `allUsers` IAM binding is added. The direct `*.run.app` URL is disabled at Google's
  frontend and would also be refused by the Host check.
- **Runtime identity.** A dedicated service account with no keys and no project role bindings. No secrets, volumes or
  command overrides.

### Cost and abuse residual

Native domain mapping is a Cloud Run preview feature with no fixed ingress cost. It cannot set an SSL policy, so TLS
1.0/1.1 cannot be disabled. It has **no pre-origin IP throttle and no hard spend cap**. Floods reach the
single-instance boundary and can bill requests, egress and up to one active 1 vCPU / 1 GiB instance (about $70/month
if kept busy continuously, at illustrative list prices). Cloud Run can briefly exceed one instance during
replacement. Set alerts on request count, `429`/`503`, instance count and billing. The immediate kill switch is
[shutdown](#shutdown).

## Verify the live service

These checks are read-only and credential-free:

```bash
dig +short mcp.sommerwire.app CNAME            # ghs.googlehosted.com.
cd mcp && npm ci && cd ..
deploy/cloudrun/check.sh --mode smoke --public-native --url https://mcp.sommerwire.app
```

Run the smoke script from the release that supplied the revision being checked. The PR #117 smoke script uses the official SDK client pinned in `mcp/package-lock.json`. It expects `/healthz` hidden (`404`),
`GET /mcp` refused (`405`), a query string refused (`404`) and a foreign Origin refused (`403`). It then expects
anonymous initialize, five tools in `tools/list` (`validate_model`, `solve`, `share_link`, `export_maa` and
`export_touchstone_band`), no session ID or CORS header, and one finite 14.15 MHz dipole solve. To confirm the direct origin stays closed, run it with `--expect-direct-denied` against the service's
`*.run.app` URL (from `gcloud run services describe`) from outside the project.

Read-only inventory, after interactive gcloud login:

```bash
deploy/cloudrun/check.sh --mode preflight --project customer-mol --region europe-west1 --service sommerwire-mcp --live
```

## Publish a new revision

The image contains `index.html`, `engine.js`, `structgen.js`, `hexgen.js`, `efhwgen.js`, `share.js` and `topology.js`, because the MCP
tools load the app's examples and model code from them. A change to the presets, the model code or `mcp/src/` reaches
the hosted server only with a new image and revision.

The image proposed in [PR #117](https://github.com/Guru-RF/sommerwire/pull/117) includes the locked production MCP dependencies,
the package and lockfile, the license and the server sources, including `mcp/src/touchstone.js`. For the catalog it
also includes `touchstone/catalog.mjs` and the `antenna.s2p` and `antenna.json` pair from each of
`touchstone/1m/`, `touchstone/1p5m/`, `touchstone/holdout-1p75m/` and `touchstone/2m/`. The four model tools use
the same solver and request limits.

1. Test locally:

   ```bash
   (cd mcp && npm ci && npm test)
   python3 deploy/cloudrun/test_deploy.py
   python3 deploy/cloudrun/test_public_native.py
   deploy/cloudrun/check.sh --mode local
   deploy/cloudrun/verify-container.sh --public-native
   ```

   `verify-container.sh` builds the linux/amd64 image and runs it read-only with all capabilities dropped and no
   privilege escalation. It checks the non-root UID and the non-writable `/app`, then runs the smoke test over loopback
   with the canonical Host. It stops its own container on exit.

2. Push the image to `europe-west1-docker.pkg.dev/customer-mol/rfguru/…`. This is a separately authorized step and
   no script does it. Record the `@sha256:` digest.

3. Stage it with no traffic. Staging leaves the service's invoker check as it is, so the live endpoint keeps serving
   its current revision:

   ```bash
   deploy/cloudrun/deploy.sh --project customer-mol --region europe-west1 --profile public-native \
     --image "$IMAGE_DIGEST" --service-account "$RUNTIME_SA" --dry-run
   ```

   Repeat with `--apply` once authorized, and note the new revision name.

4. Switch traffic through the gate. `public-native.py` verifies the domain mapping (`mcp.sommerwire.app` →
   `sommerwire-mcp`, `DomainRoutable=True`), the keyless, role-free runtime account, and the exact Ready revision
   (image, env, limits, port, probe). It also checks that the service is serving `$PREV_REV`. It then moves 100% of
   traffic, clears tags, applies `--no-invoker-iam-check --ingress=all --no-default-url` and reads the result back.

   ```bash
   deploy/cloudrun/public-native.sh --project customer-mol --region europe-west1 --publish \
     --revision "$NEW_REV" --previous "$PREV_REV" --image "$IMAGE_DIGEST" \
     --service-account "$RUNTIME_SA" --dry-run
   ```

5. Run the live smoke test above. Spot-check a preset added in the release with `validate_model` and its `example`
   name.

## Roll back

To return to an earlier public revision, run step 4 with `--revision` set to that revision and its own image digest,
and `--previous` set to the one now serving. `rollback.sh` is for the private canary. It refuses a service whose
invoker check is disabled.

## Shutdown

```bash
deploy/cloudrun/public-native.sh --project customer-mol --region europe-west1 --shutdown --dry-run
```

With `--apply`, this re-enables the invoker check, sets ingress to `internal` and keeps the default URL disabled.
Anonymous requests are then refused. Reopening is a new guarded publication (step 4) after the cause is resolved.
DNS can stay as it is.

## Private canary (optional)

`deploy.sh --profile canary` creates or updates a separate service (`sommerwire-mcp-canary` by default) with
`SOMMERWIRE_MCP_ACCESS=private-preview`. It sits behind Cloud Run IAM on its own `*.run.app` URL, with that exact
hostname in `SOMMERWIRE_MCP_PROXY_HOST`. Creation uses `--create`. Updates need `--proxy-host`, which must match the
URL Cloud Run reports. The scripts refuse a service with a disabled invoker check, a broad IAM binding, process
overrides, mounts or secret injection. Test it with a short-lived identity token on stdin:

```bash
set -o pipefail
gcloud auth print-identity-token --audiences="$RUN_URL" | \
  deploy/cloudrun/check.sh --mode smoke --url "$RUN_URL" --auth-stdin
```

`rollback.sh --to-revision` moves the canary's traffic to an exact Ready `private-preview` revision of the same
service. `--emergency-lockdown` sets ingress to `internal` and disables the default URL. Neither changes IAM.

Sources: [Cloud Run custom domains](https://docs.cloud.google.com/run/docs/mapping-custom-domains) ·
[Ingress](https://docs.cloud.google.com/run/docs/securing/ingress) ·
[Invoker check](https://cloud.google.com/run/docs/securing/managing-access#invoker_check) ·
[Container contract](https://docs.cloud.google.com/run/docs/container-contract) ·
[Maximum instances](https://docs.cloud.google.com/run/docs/configuring/max-instances) ·
[Rollbacks](https://docs.cloud.google.com/run/docs/rollouts-rollbacks-traffic-migration) ·
[Pricing](https://cloud.google.com/run/pricing)
