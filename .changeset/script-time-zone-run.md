---
"@gas-sim/core": minor
---

`gas-sim run` now runs in the script's time zone, as Apps Script does: inside the sandbox, `Date` (`getHours()`, `getTimezoneOffset()`, `toString()`, the local constructor) and Intl's default zone follow `timeZone` from `gas.config.js`, or `Etc/GMT` when it is not set, the same fallback as `gas-sim build`. The runtime sets the process `TZ` for the length of the execution and restores it afterwards, so two executions running at the same time in one process should not use different zones.
