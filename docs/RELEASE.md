# Releasing Chromashift

How to cut a release, ship it to staging and production, prove what is live, and
take it back. Every step here is something the [Release](../.github/workflows/release.yml)
or [Deploy](../.github/workflows/deploy.yml) workflow does or that you can run by hand
with the same result.

| Site | URL | Remote path | Releases kept in |
|---|---|---|---|
| Staging | https://test.1ink.us/chromashift-staging/ | `test.1ink.us/chromashift-staging` | `chromashift-releases/staging/` |
| Production | https://test.1ink.us/chromashift/ | `test.1ink.us/chromashift` | `chromashift-releases/production/` |

## Versioned public paths

Stable, selectable versions live under `/chromashift/vX.X.X/` on the same host
(e.g. `https://go.1ink.us/chromashift/v1.0.0/`). The bare `/chromashift/` path can
remain a convenience symlink or redirect to the latest.

| Version | Path | Notes |
|---|---|---|
| 0.5.0 | `/chromashift/v0.5.0/` | older crop/cr0p build |
| 1.0.0 | `/chromashift/v1.0.0/` | current Gold Edition |
| 1.2.0 | `/chromashift/v1.2.0/` | next deploy |

Because `vite.config.ts` sets `base: "./"`, relative assets work under any of these
subpaths. The VersionSelector in the top bar links to them. When cutting a new
release, copy the previous live build into its versioned directory before deploying
the new one (or deploy the new build directly into its versioned path and update the
bare path symlink).

## How a deploy works

Each site's path on the server is a **symlink** to one release directory in
`~/chromashift-releases/<target>/`, outside the web root. `deploy.py`:

1. uploads the build to `<release>.partial` (`index.html` last), then renames it to
   `<release>`. Nothing half-uploaded is ever served;
2. makes a new symlink beside the live one and renames it over the live path with
   SFTP `posix-rename`, a single `rename(2)`. Every request is served whole by
   either the old release or the new one;
3. keeps the live release and the 3 newest others (`--keep`), and deletes the rest.

A release is named `<UTC deploy time>-<first 12 chars of the commit>`, for example
`20261205T010203Z-93a2a26b870f`. `python deploy.py --target <site> --list` shows
them, with the `version.json` of each.

The first deploy onto a site that is still a plain directory (any deploy before
this process) moves that directory into the store as a release, named by its
mtime. That single step has the gap of one rename. Every later deploy and
rollback is atomic.

**Deploys never rebuild.** The Release workflow builds a tag once and attaches the
artifact and its SHA-256 manifest to the GitHub release. The Deploy workflow
downloads those, checks every file against the manifest, and ships the same bytes
to staging and then to production.

## Versions and tags

- `package.json` holds the version being released, e.g. `1.2.0`.
- A release candidate is the tag `v1.2.0-rc.N` on a commit of `main`. Any code
  change after it means a new commit, a new `rc.N+1` and staging verification again.
- The final tag `v1.2.0` goes on the same commit as the verified RC. The Release
  workflow then attaches **that RC's artifact** to `v1.2.0` (no rebuild).
- Release notes live in `docs/release-notes/v<X.Y.Z>.md`; RCs and the final
  release use the same file.

## Cut a release candidate

1. On `main`, with every blocking CI and WASM job green on the commit:
   ```bash
   git switch main && git pull
   git tag -a v1.2.0-rc.1 -m "Chromashift v1.2.0-rc.1"
   git push origin v1.2.0-rc.1
   ```
2. The Release workflow runs on the tag. From a clean checkout it runs
   `rm -rf node_modules dist && npm ci && npm run build` (`SOURCE_DATE_EPOCH` = the
   commit time) and checks `dist/version.json` is the tagged commit with
   `dirty: false`. It then publishes a **prerelease** with:
   - `chromashift-v1.2.0-rc.1.tar.gz`: `dist/`
   - `SHA256SUMS`: one line per `dist/` file, then the tarball
   - `build.log` and `sizes.md` (file, bytes, gzip bytes)

## Deploy to staging, then production

1. **Actions → Deploy → Run workflow**: target `staging`, action `deploy`, release
   `v1.2.0-rc.1`. The job:
   - downloads the artifact and checks it against `SHA256SUMS`;
   - checks `version.json` is the tag's commit and clean;
   - runs `python deploy.py --target staging --dist dist`;
   - runs `scripts/verify-deploy.mjs`: root URL serves the app, every file answers
     200 with the right MIME type **and the same bytes**, the isolation headers
     (once each), and `version.json` equals the tag commit;
   - runs the release smoke (`docs/RELEASE_SMOKE.md`) in WebGPU and WebGL, plus
     the upscalers on staging, and uploads the State of the App report.
2. Check the staging run by hand: one pass in Chrome on a real GPU, one in Safari
   or Firefox.
3. Run the workflow again with target `production`, same release. Same checks,
   against `https://test.1ink.us/chromashift/`.
4. Tag the final release on the same commit and push it:
   ```bash
   git tag -a v1.2.0 v1.2.0-rc.1^{commit} -m "Chromashift v1.2.0"
   git push origin v1.2.0
   ```
   The Release workflow attaches the RC's artifact and manifest to `v1.2.0`.

By hand (same script, same checks): download and unpack the release into `dist/`, then
```bash
grep '  dist/' SHA256SUMS | sha256sum -c --quiet -
export DEPLOY_USER=… DEPLOY_KEY=~/.ssh/id_ed25519
python deploy.py --target staging --dist dist
node scripts/verify-deploy.mjs https://test.1ink.us/chromashift-staging/ --sha "$(git rev-parse v1.2.0-rc.1^{commit})"
```

## Verify what is live

```bash
curl -s https://test.1ink.us/chromashift/version.json      # sha, dirty: false, builtAt, version
python deploy.py --target production --list                 # which release the symlink points at
node scripts/verify-deploy.mjs https://test.1ink.us/chromashift/ --sha <sha>   # needs that release in dist/
npm run release:smoke -- https://test.1ink.us/chromashift/ --sha <sha> --project release-webgpu --project release-webgl --report
```

## Roll back

### When

Roll back production when any of these is true of the live release:

- the Deploy workflow's verify or release-smoke step failed after the swap;
- the root URL does not serve the app, or `version.json` is not the release deployed;
- the app does not start, or shows a black canvas, in a supported browser (README,
  Requirements) on a real GPU;
- a regression is reported that the previous release does not have and that
  cannot be fixed with a new RC in the time it is acceptable to leave it live.

### Who decides

The repository owner decides on production rollbacks. The person who ran a
deploy **rolls back at once, without waiting**, if that deploy's own verification
fails: a release is not done until it is verified. Staging can be rolled back by
anyone running a release, at any time. Record each production rollback on the
release's tracking issue: why, from which release to which, and the time.

### How (about a minute)

1. **Actions → Deploy → Run workflow**: target `production` (or `staging`), action
   `rollback`, release empty. That points the site at the newest kept release older
   than the live one; give a release name from `--list` to choose another. The job
   prints the new listing and the live `version.json`.

   By hand:
   ```bash
   export DEPLOY_USER=… DEPLOY_KEY=~/.ssh/id_ed25519
   python deploy.py --target production --list
   python deploy.py --target production --rollback              # the one before live
   python deploy.py --target production --rollback <release>    # or a named one
   ```
2. Confirm: `curl -s https://test.1ink.us/chromashift/version.json` shows the old
   release's `sha` and `builtAt`. The browser cache holds `index.html` for at most
   10 minutes (`max-age=600`); hashed assets of both releases stay valid.
3. Open an issue for the cause. A fix ships as a new RC through staging, never as
   an edit on the server.

Rolling back again goes one release further back. `--rollback <newest release>`
goes forward again. Rolled-back releases are kept, so this works until 3 newer
deploys have pruned them.

## Rehearsal record

Rehearsed on staging on 2026-12-05 with `deploy.py` from #272: deploy, second
deploy, rollback, while polling `/`, `/version.json` and the main chunk. 501
requests, 0 not 200. The rollback took 0.97 s, and `version.json` showed the
previous build afterwards.

## Repository settings that releases rely on

- Secrets `DEPLOY_USER` and `DEPLOY_KEY` (Settings → Secrets and variables → Actions):
  the SFTP account and a private key whose public half is in that account's
  `~/.ssh/authorized_keys`.
- `main` is protected: changes land by pull request, and the blocking CI and WASM
  checks must pass.
