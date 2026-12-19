---
"@gas-sim/core": patch
---

Ship the TypeScript declarations (`dist/index.d.ts` and friends). The build deleted them, so `types` pointed to a missing file.
