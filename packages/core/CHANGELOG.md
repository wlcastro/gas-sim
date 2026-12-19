# @gas-sim/core

## 0.6.0

### Minor Changes

- 2742d47: `gas-sim auth` now reports a missing, invalid or wrong-type `client_secret.json` as incomplete setup, with the full one-time setup steps, instead of "Authentication failed". Core exports `loadClientSecret`, `findClientSecretPath` and `ClientSecretError`.
- 46c85b3: Require Node.js 24 or later. Node.js 22 reaches end of life in April 2027.

### Patch Changes

- 1676441: `gas-sim auth` now also accepts the redirect URL pasted into the terminal, so sign-in works when the browser cannot reach the local callback server (devcontainers, SSH, Codespaces). The command also exits right after signing in instead of waiting for the 5-minute timeout timer.
- 64be1ff: `gas-sim auth` now recognizes a service account key saved as `client_secret.json` and explains that a "Desktop app" OAuth client is needed.
- ea818f0: Ship the TypeScript declarations (`dist/index.d.ts` and friends). The build deleted them, so `types` pointed to a missing file.
- ba552c0: Update googleapis to 191 (google-auth-library 11, gaxios 8).
