# gas-sim Anti-Patterns

## Confirmed Technical Debt

## Documentation says queue-first writes, code does immediate writes

- Severity: HIGH
- Confidence: HIGH. This is the most important architectural drift in the repository. Status: the human-facing docs (`docs/architecture.md`, package READMEs) were aligned with immediate writes in December 2026; the queue code remains.
- Violates: Invariant #1 (single authoritative write path) + docs architecture intent
- Risk: AI agents or contributors may change the wrong layer because they trust outdated docs.
- How to avoid it:
  - Always implement write semantics in `services/SpreadsheetApp` before tuning `OperationQueue`.
  - Keep docs in `docs/architecture.md` in sync with code changes.
- What to check before making changes:
  - Confirm whether `Range.setValue`/`Range.setValues` are still bypassing `OperationQueue`.
  - Verify E2E coverage for `setValue`/`getValue`; the e2e prints read and write API calls per test.

## Treating all services as config-driven

- Severity: HIGH
- Confidence: HIGH. Core services (`Logger`, `UrlFetchApp`, `Session`, `Utilities`) are designed to be always available, but treating them as requiring `gas.config.js.services` leads to incorrect assumptions and lost functionality in plain JS mode.
- Violates: Invariants around service availability and execution model.
- Risk: user scripts expecting `UrlFetchApp` to exist in `services: []` mode may fail, causing compatibility problems with GAS patterns.
- How to avoid it:
  - Keep a strict registry of Core vs Optional services in `Runtime.buildServices()`.
  - Update docs and tests to assert `UrlFetchApp` presence independent of `services`.

## OperationQueue remains prominent despite low usage in SpreadsheetApp

- Severity: MEDIUM
- Confidence: HIGH. The queue is still exported, tested, and flushed, but the current main service paths bypass it.
- Violates: Invariant #2 (coherent architecture consistency)
- Risk: The codebase communicates two conflicting architectures at once.
- How to avoid it:
  - Align system behavior with one dominant model (deferred queue + flush or immediate with queue emulation).
  - Explicitly document which path is source of truth in unit tests.
- What to check before making changes:
  - Search for direct calls to sync API via `SyncBridge` in service impls.
  - Check `Runtime` and `OperationQueue` classes for overlapping responsibilities.

## Hardcoded CLI version

- Severity: MEDIUM
- Confidence: HIGH. `packages/gas-sim/src/cli.ts` hardcodes `0.2.0` while the package manifest is `0.4.0`.
- Violates: Invariant #3 (single source of truth for version)
- Risk: incorrect CLI version output, release confusion, support friction.
- How to avoid it:
  - Use package metadata `process.env.npm_package_version` or inject during build.
  - Ensure CLI and package versions are validated in CI.
- What to check before making changes:
  - `packages/gas-sim/package.json` version and `src/cli.ts` output values.

## Root package depends on published packages inside the same monorepo

- Severity: MEDIUM
- Confidence: HIGH. Root `package.json` lists `@gas-sim/core` and `gas-sim` in dependencies.
- Violates: Invariant #4 (workspace boundary isolation)
- Risk: ambiguous workspace-vs-published dependency behavior and release hygiene confusion.
- How to avoid it:
  - Keep root workspace manifest with `workspaces` only and use `devDependencies` for local package refs in CI if needed.
- What to check before making changes:
  - Ensure `package.json` dependency references do not break local install for consumers.

## Dynamic `require()` for services and config

- Severity: HIGH
- Confidence: HIGH. Used in `Runtime.buildServices()` and `ConfigLoader.ts`.
- Violates: Invariant #5 (static traceability of service graph)
- Risk: weaker static analysis, subtle module-cache semantics, and less explicit dependency flow.
- Context: this is also a pragmatic optimization for plain JS mode and JS config support.
- How to avoid it:
  - Use explicit service registration map with typed factories for each plugin.
  - Restrict dynamic require to a single entrypoint that is audited and deterministic.
- What to check before making changes:
  - Ensure code path with `services: []` and plain JS mode remains valid.

## Broad `unknown` and `any` usage around Google API responses

- Severity: MEDIUM
- Confidence: HIGH. Several internal response shapes are partial and many bridge layers use `unknown` or `any`.
- Violates: Invariant #6 (type safety in core runtime)
- Risk: weaker compile-time guarantees and easier drift against real API response shapes.
- How to avoid it:
  - Add typed response interfaces in `types.ts` and map untrusted fields.
  - Validate `SyncBridge` encloses deserialization in strict helpers.
- What to check before making changes:
  - Run `npm run lint` and inspect `any`/`unknown` hotspots with `--noImplicitAny`.

## Weakly specified concurrency model

- Severity: HIGH
- Confidence: MEDIUM. `Runtime` holds mutable logs and caches; concurrent reuse of one runtime instance is not documented or guarded.
- Violates: Invariant #7 (single-threaded runtime ownership)
- Risk: hidden race conditions if future code tries to share runtime instances.
- How to avoid it:
  - Make runtime instance single-use, create per execution, and clear state after run.
  - Document `Runtime` as not thread-safe and add assertions on `isRunning`.
- What to check before making changes:
  - Inspect all call sites that instantiate `Runtime` for shared reuse.

## Ambiguous sandbox claims around `globalThis`

- Severity: HIGH
- Confidence: HIGH. Docs imply a broader blocking guarantee than the tests actually verify.
- Violates: Invariant #8 (sandbox isolation guarantees)
- Risk: overconfidence in sandbox restrictions.
- How to avoid it:
  - Add explicit negative tests for prohibited globals (`process`, `require`, `fs`, etc.).
  - Document exactly which built-ins are available.
- What to check before making changes:
  - Validate `ContextBuilder` and `vm.createContext` property set.

## Architectural Smells

## Hybrid immediate-write plus deferred-flush model without a single dominant abstraction

- Severity: CRITICAL
- Confidence: HIGH. Some errors and tests still talk about flushing queued ops on failure, while implemented SpreadsheetApp writes happen immediately.
- Violates: Invariant #1 (single authoritative write path)
- Risk: maintenance cost and inconsistent reasoning across modules.
- How to avoid it:
  - Prefer one canonical write model and migrate all implementations accordingly.
  - Add assertion tests that check `setValue` writes in-memory and flush semantics behave consistently.
- What to check before making changes:
  - Review the relation between `Range`, `OperationQueue`, and `SpreadsheetExecutor`.

## Exporting internal primitives as public API without a clear stability story

- Severity: MEDIUM
- Confidence: MEDIUM. `OperationQueue` and `ExecSyncBridge` are exported publicly, but the repo does not document whether external consumers should rely on them.
- Violates: Invariant #9 (API stability contract)
- Risk: accidental API surface lock-in.
- How to avoid it:
  - Clearly mark this as internal in package README and exports.
  - Prefer consumer-facing APIs in `gas-sim` package.
- What to check before making changes:
  - Check `package.json` exports and module entry points.

## Non-configurable timeouts in sync bridges

- Severity: HIGH
- Confidence: HIGH. Both sync bridge implementations use a hardcoded 30s timeout path.
- Violates: Invariant #10 (runtime configurability)
- Risk: slow or flaky networks produce brittle behavior with no caller control.
- How to avoid it:
  - Add a configurable timeout setting in `gas.config.js` and / or env var.
  - Fallback to safe default (60s) with runtime override.
- What to check before making changes:
  - Confirm existing tests assume 30s and update them.

## Dangerous Areas For Future Changes

- Severity: CRITICAL
- Robust warning: These are crash zones; change only with explicit test coverage and cross-team review.
- Confidence: HIGH. Changing write semantics without updating README, `docs/architecture.md`, tests, and E2E scripts would deepen existing drift.
- Violates: Invariant #11 (change gating via tests and docs)
- Warning:
  - ⚠️ If you alter write semantics, invalidation must be audited in `OperationQueue`, `Range`, `ValueCache`, and E2E workflows.
  - ⚠️ If you alter auth path, do both sync worker and runtime fallback checks.
- Confidence: HIGH. Changing auth resolution without updating both worker and child-process bridge paths would produce inconsistent behavior.
- Confidence: HIGH. Changing sheet mutation methods without reviewing cache invalidation can silently corrupt execution fidelity.

## Unknowns

- Severity: LOW
- Confidence: LOW. UNKNOWN whether the current hybrid architecture is temporary transition state or an accepted long-term compromise.

## AI Failure Modes

- Severity: CRITICAL
- Description: Patterns where agent-generated changes can break behavior.

1. Assuming `OperationQueue` is primary write model
   - Violates: Invariant #1. In current code, `SpreadsheetApp` may write through cache and the queue is an optimization layer.
   - How to avoid: Always inspect `Range.setValue`, `Range.setValues`, and `executeOperationBatch` linkage before refactors.
   - Check: existing tests for read-after-write and write-order semantics.

2. Assuming full GAS parity
   - Violates: Invariant #12 (explicit API parity guarantees)
   - How to avoid: Treat parity as progressive; add tests for each parity scenario and document known gaps.
   - Check: performance-specific features (triggers, macros, onEdit) are not implemented.

3. Treating cache as source of truth
   - Violates: Invariant #13 (cache should be invalidation-friendly)
   - How to avoid: Keep cache scoped to runtime execution and clear after callback.
   - Check: `ValueCache.clear` is called in `Runtime` finalization.

4. Ignoring `invariants.md`
   - Violates: Invariant #11 (change gating via tests and docs)
   - How to avoid: Read and link invariants before coding; update invariants with new patterns.
   - Check: CI lint includes invariant compliance checklist.

