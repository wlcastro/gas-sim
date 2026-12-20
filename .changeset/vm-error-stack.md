---
"@gas-sim/core": patch
---

Keep the type and stack of errors thrown by user code. Errors from the VM sandbox were wrapped in a plain `Error`, which hid the line of the user's script.
