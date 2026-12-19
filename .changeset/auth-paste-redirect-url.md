---
"@gas-sim/core": patch
---

`gas-sim auth` now also accepts the redirect URL pasted into the terminal, so sign-in works when the browser cannot reach the local callback server (devcontainers, SSH, Codespaces). The command also exits right after signing in instead of waiting for the 5-minute timeout timer.
