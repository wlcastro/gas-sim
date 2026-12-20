---
"@gas-sim/core": minor
"gas-sim": minor
---

OAuth tokens are now saved per OAuth client in `~/.gas-sim/credentials/<client_id>.json`, readable by you only, so projects with different OAuth clients no longer overwrite each other's token (issue #42, ADR-004). The new `GAS_SIM_HOME` environment variable replaces `~/.gas-sim`, for the global `client_secret.json` and for tokens: in a devcontainer or Docker, point it at a persistent volume. Tokens are still never read from the project folder. An existing `~/.gas-sim/credentials.json` keeps working until the next refresh or `gas-sim auth`. `gas-sim auth --status` and the "Not authenticated" error now print the client secret in use and the token path checked. `isAuthenticated()` and `getCredentialsPath()` take an optional `projectDir`, and `getGasSimHome()` and `findCredentialsPath()` are new exports.
