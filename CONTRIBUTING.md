# Contributing to gas-sim

Thanks for your interest in gas-sim. This guide explains how to set up the project, how the repository is organized and how to get a change merged.

By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to contribute

- **Report a bug.** Open an issue with the GAS code you ran, what Google Apps Script does and what gas-sim did instead. A difference from real GAS behavior is a bug, since fidelity is the project's goal.
- **Propose a feature.** Open an issue before writing code for anything larger than a small fix, so the design can be discussed first. Check the [Roadmap](README.md#roadmap) and [docs/service-model.md](docs/service-model.md).
- **Improve the docs.** Fixes to the README and `docs/` are always welcome.
- **Security issues** must not be reported in public issues. See [SECURITY.md](SECURITY.md).

## Development environment

You need **Node.js 24 or later** (the repository's `.nvmrc` pins the version used in development) and npm.

The easiest way to get a ready environment is the included **devcontainer**: open the repository in VS Code with the Dev Containers extension, or in GitHub Codespaces, and choose "Reopen in Container". Dependencies are installed automatically.

Without the devcontainer:

```bash
git clone https://github.com/wlcastro/gas-sim.git
cd gas-sim
npm ci
```

## Everyday commands

Run these from the repository root:

```bash
npm run build   # build all packages
npm test        # run the unit tests of every package
npm run lint    # run ESLint on the whole repository
```

To try the CLI against the example project:

```bash
npm run build
cd examples/hello-sheets
npx gas-sim run main
```

The unit tests use the Node built-in test runner (`node:test`) and never call Google APIs: external calls are replaced by a mock executor. Tests that run against a real spreadsheet are manual scripts that need your own credentials; see [packages/core](packages/core) for how to run them.

## Repository structure

This is an **npm workspaces** monorepo. The three packages are published independently to npm:

```
gas-sim/
├── packages/
│   ├── core/                 # @gas-sim/core: runtime engine (library)
│   │   └── src/
│   │       ├── runtime/      # VM sandbox, sync bridges, caches
│   │       ├── services/     # GAS service implementations
│   │       ├── auth/         # OAuth2
│   │       └── config/       # gas.config.js loader
│   ├── gas-sim/              # gas-sim: the CLI (bin: gas-sim)
│   └── create-gas-script/    # create-gas-script: project scaffolding
├── examples/                 # example GAS projects
├── docs/                     # architecture, service model and ADRs
└── .agents/                  # context for AI coding agents (see AGENTS.md)
```

| Package | npm name | Purpose | CLI |
|---------|----------|---------|-----|
| `packages/core` | `@gas-sim/core` | Runtime engine, services, auth | No |
| `packages/gas-sim` | `gas-sim` | `gas-sim run`, `gas-sim auth` | Yes |
| `packages/create-gas-script` | `create-gas-script` | Project scaffolding | Yes |

`gas-sim` depends on `@gas-sim/core`. `create-gas-script` is standalone and does not depend on core. The root `package.json` is private and only orchestrates the workspaces.

Before changing runtime behavior, read [docs/architecture.md](docs/architecture.md) and [docs/service-model.md](docs/service-model.md). Significant design decisions are recorded as ADRs in [docs/adr](docs/adr), using [the template](docs/adr/adr-template.md).

## Branches and pull requests

- `master` holds released code. `develop` is the integration branch.
- Create your branch from `develop` and open the pull request against `develop`.
- Only `develop` is merged into `master`. A required check (`Source branch`) fails any pull request into `master` from another branch.
- Name branches `<type>/<short-description>` in kebab-case, for example `fix/value-cache-invalidation`.
- Keep one concern per pull request. Before opening it, make sure `npm run build`, `npm test` and `npm run lint` pass.
- Add or update tests for any behavior change, and update the docs when user-facing behavior changes.

## Commit messages

Commits follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <description>
```

- **Types:** `feat`, `fix`, `refactor`, `test`, `docs`, `chore`.
- **Scope:** the area touched, such as `runtime`, `spreadsheet`, `range`, `cli` or `auth`.
- **Description:** imperative and short ("fix cache invalidation", not "fixed cache invalidation").
- One commit per functional change. Do not mix refactoring with features, or formatting with logic.

## Testing the published experience locally

You can simulate the `npx` experience without publishing by packing the packages:

```bash
npm run build
(cd packages/core && npm pack)
(cd packages/gas-sim && npm pack)
(cd packages/create-gas-script && npm pack)

node packages/create-gas-script/dist/index.js my-test-project
cd my-test-project
npm install ../packages/gas-sim/gas-sim-*.tgz ../packages/core/gas-sim-core-*.tgz
npx gas-sim run main
```

Or link them instead:

```bash
npm run build
(cd packages/core && npm link)
(cd packages/gas-sim && npm link && npm link @gas-sim/core)
(cd packages/create-gas-script && npm link)

npx create-gas-script my-test-project
cd my-test-project
npm link gas-sim
npx gas-sim run main
```

## Releasing (maintainers)

The packages are versioned independently. When `@gas-sim/core` has a breaking change, bump its version and update the dependency range in `gas-sim`. Publish in dependency order:

1. `@gas-sim/core`
2. `gas-sim`
3. `create-gas-script`

Publishing runs in GitHub Actions, not on a maintainer's machine. After the "Version packages" changes reach `master`, run the **Publish** workflow (`.github/workflows/publish.yml`) on `master`. It runs lint and the tests, then `.github/scripts/stage-publish.mjs`, which runs `npm stage publish` for each package whose version is not on npm yet, in dependency order. npm trusted publishing signs the job in with OIDC, so no npm token is stored, and every tarball gets a provenance statement that ties it to this repository and commit. The workflow then pushes the tags and creates the GitHub Releases.

Staged versions are not public yet. Approve them on npmjs.com, under **Staged Packages** (several at once with one 2FA challenge), or with `npm stage approve <stage-id>`. Until then, `npm install` does not see them.

Each package must list the workflow once on npmjs.com, under **Settings → Trusted publishing**: user `wlcastro`, repository `gas-sim`, workflow `publish.yml`, environment `npm`, with **Allow npm publish** left unchecked so the workflow can only stage. A new trusted publisher expires unless a publish validates it within 2 days, so create it right before a release. Then set **Publishing access** to "Require two-factor authentication and disallow tokens".

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
