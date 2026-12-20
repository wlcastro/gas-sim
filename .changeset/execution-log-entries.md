---
"@gas-sim/core": minor
---

Record the execution log with time and level. `ExecutionResult.logEntries` and `Runtime.getLogEntries()` give each `Logger`/`console` entry as `{ time, level, message }`, with the GAS levels `Info`, `Warning` and `Error`. The entries are still available after the run throws, and `Logger.clear()` does not remove them, like the GAS execution log.
