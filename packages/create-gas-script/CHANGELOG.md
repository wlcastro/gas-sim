# create-gas-script

## 0.3.2

### Patch Changes

- 6781d1c: Drop the `chalk` dependency: terminal colors now come from Node's built-in `util.styleText`. Output is unchanged, and `NO_COLOR` and `FORCE_COLOR` still work. This removes six packages from the install, all of them unmaintained for years.
- 1698cbb: The `timeZone` comment in the generated `gas.config.js` says that `gas-sim run` also uses it.

## 0.3.1

### Patch Changes

- dafba76: The generated `gas.config.js` mentions the `timeZone` option that `gas-sim build` writes to `appsscript.json`.

## 0.3.0

### Minor Changes

- 46c85b3: Require Node.js 24 or later. Node.js 22 reaches end of life in April 2027.
