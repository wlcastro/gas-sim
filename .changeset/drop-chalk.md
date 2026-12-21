---
"gas-sim": patch
"create-gas-script": patch
---

Drop the `chalk` dependency: terminal colors now come from Node's built-in `util.styleText`. Output is unchanged, and `NO_COLOR` and `FORCE_COLOR` still work. This removes six packages from the install, all of them unmaintained for years.
