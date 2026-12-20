---
"@gas-sim/core": patch
---

`timeZone` in `gas.config.js` must be an IANA name written as such, for example `'America/Sao_Paulo'`. Offsets such as `'+03:00'` and names in the wrong case such as `'america/sao_paulo'` are now rejected: Intl accepts them, but the run would silently use UTC for them.
