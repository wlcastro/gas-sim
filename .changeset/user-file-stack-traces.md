---
"@gas-sim/core": patch
---

Run each user file as its own script named after the file, so stack traces point at the user's file and line (`at main (Code.js:2:3)`) instead of a combined bundle. All files are compiled before any runs, so a syntax error in one file stops the execution before any top-level code runs.
