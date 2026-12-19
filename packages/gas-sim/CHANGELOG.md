# gas-sim

## 0.6.0

### Minor Changes

- 46c85b3: Require Node.js 24 or later. Node.js 22 reaches end of life in April 2027.

### Patch Changes

- 2742d47: `gas-sim auth` now reports a missing, invalid or wrong-type `client_secret.json` as incomplete setup, with the full one-time setup steps, instead of "Authentication failed". Core exports `loadClientSecret`, `findClientSecretPath` and `ClientSecretError`.
- b76eb4a: `gas-sim --version` now prints the installed CLI version instead of the version of the project that runs it.
- Updated dependencies [1676441]
- Updated dependencies [64be1ff]
- Updated dependencies [2742d47]
- Updated dependencies [ea818f0]
- Updated dependencies [ba552c0]
- Updated dependencies [46c85b3]
  - @gas-sim/core@0.6.0
