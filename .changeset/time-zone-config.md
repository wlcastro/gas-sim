---
"@gas-sim/core": minor
---

`gas.config.js` accepts `timeZone`, the IANA time zone of the Apps Script project (for example `'America/Sao_Paulo'`). `gas-sim build` writes it to `appsscript.json`; `gas-sim run` does not read it.
