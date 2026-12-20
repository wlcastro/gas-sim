---
"gas-sim": minor
---

`gas-sim run` reads `timeZone` from `gas.config.js` and runs the script in that zone. When it is not set, the run uses `Etc/GMT`, like `gas-sim build`, and prints a warning.
