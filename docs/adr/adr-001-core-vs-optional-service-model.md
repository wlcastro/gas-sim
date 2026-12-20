# ADR-001: Introduce Core vs Optional Service Model

## Status

Accepted

## Context

The current service loading model treats all services as optional and config-driven via `gas.config.js`.

However, this creates inconsistencies with the Google Apps Script (GAS) runtime model:

* Some services (e.g., `UrlFetchApp`, `Logger`) are always available in GAS.
* Others (e.g., `SpreadsheetApp`) depend on external configuration and authorization.

Additionally, requiring `UrlFetchApp` to be explicitly enabled introduces unnecessary friction and diverges from expected GAS behavior.

## Problem

The system currently lacks a clear distinction between:

* Services that are intrinsic to the runtime
* Services that depend on external configuration or resources

This leads to:

* Poor developer experience (DX)
* Misleading configuration requirements
* Architectural ambiguity in `Runtime.buildServices()`

## Decision

We introduce two explicit service categories:

### Core Services (always enabled)

* Logger
* UrlFetchApp
* Session (added on 2026-12-20: in GAS it is always available and its time zone and locale need no scope)
* Utilities (added on 2026-12-20: in GAS it is always available and needs no scope)

These services:

* are always available in the runtime
* do not require configuration
* may fail at runtime, but must fail loudly and explicitly

### Optional Services (config-driven)

* SpreadsheetApp

These services:

* must be explicitly enabled via `gas.config.js`
* may depend on authentication and external state

## Implementation

* Introduce `CORE_SERVICES` and `OPTIONAL_SERVICES` registries
* Refactor `Runtime.buildServices()` to always load core services
* Load optional services only when declared in config

## Consequences

### Positive

* Improved DX (closer to GAS behavior)
* Clearer architecture
* Reduced configuration noise
* Better mental model for contributors and AI agents

### Negative

* Slight increase in runtime surface area
* Core services must be robust against environment failures

## Notes

`UrlFetchApp` uses a "fail-loud" strategy:

* Errors such as TLS misconfiguration are surfaced with actionable messages
* The service is always present but may throw on execution

## Future Work

* Extend core services as needed (e.g., Utilities). Methods a core service does not implement yet throw an explicit error instead of being undefined
* Introduce service capability flags if environment detection becomes necessary
