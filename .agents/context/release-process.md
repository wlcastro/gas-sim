# Release Process

How a gas-sim version goes from `develop` to npm. Followed for the first time with 0.8.0 (Dec 21, 2026). Source of truth: `.github/workflows/publish.yml`, `.github/scripts/stage-publish.mjs`, `.github/workflows/release-notes.yml`.

## Principles

- CRITICAL: Publishing happens only in GitHub Actions (`publish.yml`), never from a maintainer's machine. Do not run `npm publish`, `changeset publish` or `npm run release` locally.
- CRITICAL: npm trusted publishing (OIDC). No npm token is stored in the repository or its secrets.
- CRITICAL: The workflow can only **stage** a version. It becomes public only after a maintainer approves it on npmjs.com with 2FA. "Allow npm publish" stays unchecked on every trusted publisher.
- HIGH: Every tarball carries a signed provenance statement (sigstore) tying it to the repository, commit and workflow run.
- HIGH: `master` holds released code only and receives PRs from `develop` only (`branch-policy.yml`).

## Packages

Published in dependency order by `stage-publish.mjs`:

1. `@gas-sim/core` (scoped, listed under the `gas-sim` organization on npmjs.com, not in the personal package list)
2. `gas-sim` (depends on `@gas-sim/core`)
3. `create-gas-script`

## Step by step

### 1. Changesets on `develop`

- Every user-visible change merged into `develop` adds a `.changeset/*.md` file (`npx changeset`).
- A release can ship while open feature issues remain; only what is in `develop` ships.

### 2. Version packages

- Branch `chore/release-<version>` from `develop`.
- Run `npx changeset version`, then `npm install --package-lock-only` so the lockfile carries the new versions.
- Check: `npm run lint`, `npm test` (builds first), `node packages/gas-sim/dist/cli.js --version`.
- Commit `chore(release): version packages`, PR into `develop`, merge.

### 3. Promote to `master`

- PR from `develop` into `master`. The branch policy check rejects any other source branch. Merge.

### 4. Run Publish

- GitHub → Actions → **Publish** → Run workflow, branch `master`. The job refuses any other ref.
- The job: checks npm ≥ 11.15.0, `npm ci`, lint, tests, then `stage-publish.mjs`:
  - a version already on npm is not staged again;
  - a new version is staged with `npm stage publish --workspace <dir> --access public`;
  - every `<name>@<version>` tag missing on origin is created and printed on stdout (npm's own output goes to stderr).
- The workflow pushes those tags and starts **Release notes** for each, which creates the GitHub Release from the package CHANGELOG. Only `gas-sim@*` is marked Latest.
- The job runs in the `npm` environment. If a required reviewer is set there, approve the run first.

### 5. Approve on npm

- npmjs.com → account menu → **Staged Packages**. Approve each staged version with 2FA (several at once with one challenge).
- Until then `npm install` does not see the version and `latest` stays on the previous one.

### 6. Verify

- `npm view <package> dist-tags` shows the new `latest` for the three packages.
- The npm package page shows the provenance badge.
- GitHub shows the three tags and Releases.

## When it fails

- **Tags or Releases missing after approval:** run Publish again on `master`. It stages nothing and creates only the missing tags and Releases.
- **`409 Cannot stage previously published version`:** the version is staged but not approved. Approve or reject it on npmjs.com, then re-run.
- **`ENEEDAUTH` / OIDC error:** the trusted publisher of that package does not match. It must read exactly: GitHub Actions, user `wlcastro`, repository `gas-sim`, workflow `publish.yml`, environment `npm`. npm does not validate these fields on save.
- **A new trusted publisher shows "Pending validation":** it expires unless a publish validates it within 2 days. Create or recreate it right before a release.
- **A Release is missing for a tag pushed by hand:** GitHub sends no push event when more than three tags are pushed at once. Publish starts Release notes itself, so this only affects manual pushes: run Release notes by hand with the tag.

## One-time setup (done for 0.8.0)

- Trusted publisher on each of the three packages: Settings → Trusted publishing, values above, "Allow npm publish" and "Allow npm dist-tag" unchecked.
- Optional: the `npm` environment in GitHub Settings → Environments, with a required reviewer and `master` as the only deployment branch.
- Recommended: Settings → Publishing access → "Require two-factor authentication and disallow tokens" on each package, then revoke old automation tokens.
