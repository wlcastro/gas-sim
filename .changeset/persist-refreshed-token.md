---
"@gas-sim/core": patch
---

Saved tokens without an `expiry_date`, or with less than a minute left, are now refreshed before use; before, a token without `expiry_date` was never refreshed by gas-sim. Tokens that googleapis refreshes on its own during a run are now saved too, so the next run does not refresh again. Token files are written atomically, and a failed save only prints a warning.
