---
"@gas-sim/core": minor
---

New core service `Session`, always available like `Logger` and `UrlFetchApp`. `Session.getScriptTimeZone()` returns `timeZone` from `gas.config.js`, or `Etc/GMT` when it is not set, and `getTimeZone()` (deprecated in Apps Script) returns the same. `getActiveUserLocale()` returns the machine's locale in the Apps Script form, such as `pt_BR`. `getActiveUser()`, `getEffectiveUser()`, `getTemporaryActiveUserKey()` and `getUser()` are not implemented yet and throw.
