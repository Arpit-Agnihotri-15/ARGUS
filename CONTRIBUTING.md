# Contributing to ARGUS

Clone the repository once using the [setup instructions](README.md#local-development). Keep the shared paths intact. Your drive, parent directory and private notes can differ.

| Directory | Contents |
| --- | --- |
| `aegis-extension/` | Current unpacked browser extension, tests and developer tools |
| `aegis-site/` | Website and Athena API |
| `scripts/` | Release packaging and optional Windows sync |
| `aegis-docs/` | Private, ignored documents and local build history |

## Make a change

Start from a clean checkout. Commit unfinished work on your own branch before switching.

```sh
git switch main
git pull --ff-only origin main
git switch -c feature/dashboard-filters
```

Use a short descriptive branch name such as `fix/outlook-refresh`. Stage only intended paths, inspect the diff and push your branch.

```sh
git add -p
git diff --cached
git commit -m "Filter dashboard records by provider"
git push -u origin HEAD
```

Open a pull request into main. Explain the problem, implementation, checks run and any permission or data-flow changes. Include redacted screenshots for UI work. Ask a teammate to review before merging. Prefer squash merges for one archive snapshot per change.

Keep real messages, tokens, private keys, reports and local builds out of Git. Use synthetic fixtures. Keep credentials in local environment files or deployment secrets.

## Check your work

From the repository root for extension and tooling changes, run

```sh
node aegis-extension/tests/run-tests.js
node aegis-extension/tests/run-gmail-auth-tests.js
node scripts/package.mjs
node scripts/test-sync.mjs
```

The package command reads committed HEAD. Extract `dist/AEGIS.zip` and smoke-test the popup and a non-sensitive message in each supported provider. Review the runtime file list in `scripts/package.mjs` when adding assets. The sync test uses disposable Git repositories.

For website changes, run `npm ci`, `npm run check` and `npm run e2e` inside `aegis-site/`. See the [integration notes](README.md#connect-the-prototype).

## Optional Windows sync

Use a full clone with Git, Node.js 24+, Windows tar and authenticated access to origin. From the repository root in PowerShell, run once manually or install the scheduled task.

```powershell
.\scripts\sync-argus.ps1
.\scripts\setup-auto-sync.ps1
Get-Content .git\argus-sync.log -Tail 10
```

**ARGUS main sync** runs silently every 15 minutes while signed in. Windows Script Host (wscript.exe) must be enabled. For existing installations, rerun setup once after pulling this change. Install it for one clone per user. It runs a local copy of the scripts. Review changes and rerun setup to refresh that copy. Remove the schedule with `.\scripts\setup-auto-sync.ps1 -Remove`. Removal leaves archives intact.

- Clean main follows origin/main by fast-forward only. With local changes, another branch or an ongoing Git operation, sync leaves the checkout untouched and archives committed origin/main snapshots only. Keep aegis-docs ignored and untracked on all branches. Local commits ahead of or divergent from origin require manual review.
- A fresh archive starts at the current snapshot. Existing archives resume from the last indexed commit. Each subsequent first-parent extension change, excluding tests alone, creates a numbered folder with full committed Source and a runtime ZIP. Same-version changes use distinct commit IDs.
- Website-only changes update the checkout without creating a build. The script leaves Original Import.csv and previous folders alone. Back up private documents separately.
- If sync fails, inspect the log and `git status`. Close Build Index.csv in Excel before retrying. After an interrupted run, verify no sync is active before removing a stale `.git/argus-sync.lock` directory. Review any unindexed folder before retrying.
- Reload the unpacked extension and refresh mail tabs to use updated code. Sync does not publish or install releases.

## Publish a stable release

1. Increase the numeric version in `aegis-extension/manifest.json` (for example, 1.43.3 to 1.43.4). Update version_name, CHANGELOG.md and the version checks in `tests/run-phase1-release-gate.js` and `tests/run-source-regressions.js` under aegis-extension.
2. Run the checks above, smoke-test the committed package and merge the reviewed pull request into main.
3. Check the [release workflow](.github/workflows/extension-release.yml) and [latest download](https://github.com/Arpit-Agnihotri-15/ARGUS/releases/latest). No manual tag or ZIP upload is needed.

Every push to main that increases the manifest version triggers publication after checks pass, including direct pushes. GitHub creates the tag at the tested commit and publishes AEGIS.zip and its SHA-256 checksum. Pull requests and same-version changes do not publish. If publication fails transiently, rerun the failed job in Actions. Never move a release tag.
