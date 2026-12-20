# ADR-004: OAuth Token Storage

## Status

Accepted

## Context

gas-sim signs in to Google with the user's own OAuth client (a "Desktop app" client). Two files are involved:

* `client_secret.json`, the OAuth client. It is resolved local-first: `<project>/.gas-sim/client_secret.json`, then `~/.gas-sim/client_secret.json`.
* `credentials.json`, the saved tokens, including the refresh token. It is always read from and written to `~/.gas-sim/credentials.json` (`CREDENTIALS_PATH` in `packages/core/src/auth/GoogleAuth.ts`).

Keeping tokens out of the project is deliberate and documented in `SECURITY.md`: tokens should never end up in a commit.

Issue #42 reports that a project keeping both files in `<project>/.gas-sim/` is reported as unauthenticated. This shows up in devcontainers and Docker runs, where `$HOME` is not persisted but the project folder is. The issue asks that the token be resolved like the client secret: project first, then global.

Two more facts matter:

* A refresh token belongs to the OAuth client that issued it. Today, two projects with different project-local clients share the single global `credentials.json`, so the token of one is refreshed with the client of the other, and the refresh fails.
* For a "Desktop app" client, Google does not treat the client secret as confidential. The refresh token is the real secret: it grants access to the user's spreadsheets until it is revoked.

## Problem

Saved tokens are stored in one global file that is not tied to the OAuth client that issued them and that cannot be moved, so:

* projects with different OAuth clients overwrite and break each other's token;
* environments where `$HOME` is not persisted (devcontainers, Docker) lose the token on every rebuild, and the "Not authenticated" message does not say where gas-sim looked.

## Decision

Tokens stay outside the project, stored per OAuth client, in a configurable home directory.

1. **One token file per OAuth client.** Tokens are stored at `<gas-sim home>/credentials/<client_id>.json`, where `client_id` comes from the `client_secret.json` in use. Reading, refreshing and saving all use that file.
2. **`GAS_SIM_HOME` sets the gas-sim home directory.** It defaults to `~/.gas-sim`. It replaces `~/.gas-sim` everywhere, for the global `client_secret.json` and for tokens. It is read when a path is resolved, not when the module loads. In a container, it points at a mounted volume.
3. **Tokens are never resolved from the project folder.** `client_secret.json` keeps its project-first lookup; tokens do not get one.
4. **Token files are written with mode `0600`**, and the `credentials/` directory with `0700`.
5. **Errors and status name the paths.** "Not authenticated" and `gas-sim auth --status` print the client secret in use, the token path that was checked, and, when the token is missing, a hint about `GAS_SIM_HOME` for containers.

## Alternatives Considered

* Resolve tokens like the client secret, project first, then global (the request in issue #42) → rejected because it puts the refresh token inside the project tree. A missing `.gitignore` entry, a `COPY . .` in a Dockerfile, a zip of the project or a synced folder then carries the token with it. Protection by `.gitignore` fails silently; keeping the token out of the project does not depend on anyone remembering a rule.
* Keep a single global `credentials.json` and only add `GAS_SIM_HOME` → rejected because it leaves the token shared between OAuth clients, and the refresh failure that comes with it.
* Do nothing and document the workaround (copy `.gas-sim/` to `~/.gas-sim/`) → rejected because the workaround assumes the token is kept in the project, and the client mismatch remains.

## Implementation

* `GoogleAuth.ts`: replace the module-level `GLOBAL_GAS_SIM_DIR` and `CREDENTIALS_PATH` constants with functions that read `GAS_SIM_HOME` at call time. Token load and save take the resolved client config, so they know the `client_id`.
* `isAuthenticated(projectDir?)` and `getCredentialsPath(projectDir?)` gain an optional `projectDir`, needed to find the client secret and therefore the `client_id`. Without it they use the global client secret, as today.
* `packages/gas-sim/src/commands/auth.ts`: `--status` and the pre-auth summary pass `projectDir` and print the paths described above.
* The sync bridge workers already receive `projectDir`, so they need no change beyond the new signatures.
* `e2e/e2e-spreadsheet.ts` and `bench/syncbridge-google.bench.ts` stop hard-coding `~/.gas-sim/credentials.json` and use `getCredentialsPath()`.
* Docs: README (auth section and a devcontainer/Docker note), `packages/gas-sim/README.md`, `SECURITY.md`, `.agents/context/business-rules.md`, `data-model.md`, `api-contracts.md`, the comment on `StoredCredentials` in `types.ts`, and `decision-log.md`.
* Migration: when `credentials/<client_id>.json` does not exist and the legacy `<gas-sim home>/credentials.json` does, the legacy file is read. The next save (refresh or `gas-sim auth`) writes the per-client file. The legacy file is left in place, since it may belong to another client. If the legacy token belongs to another client, the refresh fails and the user is told to run `gas-sim auth`.
* Release: a minor changeset for `@gas-sim/core` and `gas-sim`.

## Consequences

### Positive

* Projects with different OAuth clients no longer break each other's token.
* Devcontainers and Docker keep the token across rebuilds by mounting one volume and setting `GAS_SIM_HOME`, with nothing secret in the project.
* The "Not authenticated" message says where gas-sim looked, which is the confusion behind issue #42.
* The rule in `SECURITY.md` stays true and gets stronger (`0600`).

### Negative

* Container users must configure a volume and `GAS_SIM_HOME` once; it does not work with zero setup.
* The token file name depends on the client secret, so authentication now needs a readable client secret even to check status.
* A user can still point `GAS_SIM_HOME` inside the project. gas-sim does not forbid it.
* Users switching clients accumulate token files under `credentials/`.

## Invariants Impact

* Unchanged, now explicit: tokens are never read from or written to the project folder.
* Introduced: a token is only ever used with the OAuth client whose `client_id` names its file.
* Introduced: `GAS_SIM_HOME`, when set, is the only gas-sim home; `~/.gas-sim` is not consulted.

## Notes

Closes the discussion in issue #42. The project-local lookup of `client_secret.json` is unchanged.
