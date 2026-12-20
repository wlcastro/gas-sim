---
"@gas-sim/core": minor
---

New core service `Utilities`, always available like `Logger` and `Session`. `Utilities.formatDate(date, timeZone, format)` gives the same text as Apps Script: Java `SimpleDateFormat` patterns, English names whatever the locale, Java's zone names for `z` and `zzzz` (`BST`, `IST`, `GMT-03:00`), Java's handling of zone IDs (an unknown zone falls back to GMT) and Apps Script's error messages, in English or in Portuguese by the machine locale. The other `Utilities` methods are not implemented yet and throw.
