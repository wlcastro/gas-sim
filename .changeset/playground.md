---
"@gas-sim/core": minor
---

New optional `playground` path in `gas.config.js`. Its `.js` files run after `files/`, in the same global scope, so local-only scripts can exercise the project (private `_` functions included) without living in `files/`. It has no default: projects that do not set it load nothing new. `loadPlaygroundFiles()` is exported.
