---
"@gas-sim/core": minor
---

Library functions whose name ends in `_` are now private, as in Apps Script: they are left out of the library's namespace, so `MyLib.helper_` is `undefined` in the script that uses the library. Code inside the library still calls them. Variables are unchanged.
