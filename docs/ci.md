# Continuous integration

`.github/workflows/ci.yml` runs on pushes, pull requests, and manual dispatch.
It uses read-only repository permissions and does not require production secrets.

- Frontend: Node.js 22, `npm ci`, `npm test`, `npm run build`, `npm run build:app`,
  then Playwright Chromium installation and `npm run test:storage:browser`.
- Backend: the Go version from `backend/go.mod`, a disposable PostgreSQL 17 service, numbered migrations, and `go test -count=1 ./...` in `backend/`.
- Vitest discovers only `tests/**/*.test.ts`, excluding tests in sibling worktrees.

These checks do not deploy the app or build an APK. Generated frontend output
is a build check, not a published release. Linux CI skips the existing
Windows-only credential encryption test. CI supplies `BUDGETYAR_TEST_DATABASE_URL`
for the simulated payment lifecycle, concurrent first-save conflicts, and
account isolation and deletion. Local integration tests can use a separate
disposable database with the numbered migrations applied. Real-provider
acceptance remains open.

After pushing, confirm both jobs pass on GitHub. To enforce them before merging,
configure branch protection or a ruleset requiring `Frontend tests and builds`
and `Backend tests`. Adding this workflow alone does not enforce checks in
Vercel or prevent direct production deployments.

The storage browser checks cover export/import in fresh contexts, reload,
preservation of corrupt records with raw recovery export, quota failure/retry,
confirmed device deletion, and stale-tab write blocking.
The same command runs first-use and finance acceptance in Chromium at mobile
and desktop viewport sizes. It covers the first expense at reduced viewport
height, the backup entry point, privacy and support links, setting or resetting
a budget after restoring an empty budget list, and paying and undoing an
installment. The reduced viewport exercises available space only. Test a real
mobile keyboard and screen reader separately.

## Preview release and rollback

1. Build the candidate in a Vercel Preview environment. Use synthetic data with
   a separate backend and database if the candidate needs account or cloud
   features. Set the four commercial feature flags to `0` for the free beta.
   Keep the preview backend's database and service configuration separate from
   production. Record the Git SHA, preview URL, app version and build ID.
2. Run `node scripts/check-web-release.mjs https://<preview-origin>`. It checks
   that the published version, update manifest and selected shell files agree,
   that account responses are JSON, and that disabled billing and advice APIs
   return JSON 404 responses. During local review, use `--static` for a server
   serving the generated directory without API functions.
3. Check GitHub CI and manually test a supported phone before promotion. Exercise
   backup recovery with synthetic data. Export a file, restore it in a fresh
   browser profile, reopen the app, and verify transactions and linked ledger
   entries. If testing cloud, rehearse conflicting saves and verify both device
   copies are recoverable before choosing which one to keep.
4. Save the verified prior deployment ID before promoting the candidate. A hash
   mismatch, non-JSON API response, failed backup recovery, or reproducible wrong
   balance blocks promotion. If one occurs after release, stop the rollout and
   restore the last verified deployment in Vercel. Recheck the version, update
   manifest and device data recovery. Keep incident reports free of actual
   amounts, account names, tokens and files.
5. The release owner assigns alert recipients and a response time before
   promotion. Monitor failed release checks and frontend/back-end error rates
   in the hosting dashboard. The Go health endpoint reports the backend
   revision and whether configuration is present. It does not check database
   connectivity.

## Release security checks

CI audits production npm dependencies and fails on high or critical findings.
It also runs the cloud browser acceptance with synthetic API responses. The
test verifies that a 409 preserves both copies, a reload leaves the conflict
visible, and a confirmed cloud download preserves the previous device data
as a backup.

Gitleaks scans commits after the last public base, `656a418`, with findings
redacted. A separate local scan of the earlier Git history flagged a
browser-exposed BRS key in 52 old generated files and six storage-key name
matches in source. The historical findings are tracked separately and the scan
range is explicit. Verify the old BRS key with the provider and rotate it
if it is active before enabling market rates publicly. Live alert
configuration and live provider payment acceptance remain open.
