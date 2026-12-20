---
"gas-sim": minor
---

`gas-sim run` shows the run like the GAS execution log: `Execution started`, each log with its time and colored level, then `Execution completed` or the error. Logs written before an error are no longer lost. Choose the look with `--log-style`, `GAS_SIM_LOG_STYLE` or `logStyle` in `gas.config.js`: `box` (default), `lines`, `bar`, `rail` or `plain`, which is used automatically when the output is not a terminal. The whole log, errors included, now goes to stdout.
