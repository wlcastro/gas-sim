# Service Model

## Status: SOURCE OF TRUTH (SSOT)

This document defines the **authoritative service architecture** of gas-sim.

### Rules

* This is the SINGLE SOURCE OF TRUTH for service behavior
* All other documents MUST conform to this model
* If any document contradicts this file:
  → This file prevails
  → The other document must be updated

---

## Purpose

Define how services are classified, loaded, and behave at runtime.

---

## Service Categories

### Core Services (always available)

* Logger
* UrlFetchApp
* Session
* Utilities

#### Characteristics

* Always injected into the VM context
* Do NOT require configuration
* Represent intrinsic GAS runtime capabilities
* Must exist in ALL executions (including plain JS mode)
* May fail at runtime, but MUST fail loudly with actionable errors

---

### Optional Services (config-driven)

* SpreadsheetApp

#### Characteristics

* Must be explicitly enabled via `gas.config.js`
* May depend on authentication and external APIs
* Not available in plain JS mode unless configured
* Accessing them without configuration results in runtime error

---

## Runtime Loading Model

Runtime MUST follow:

1. Load ALL Core Services
2. Load Optional Services from `config.services`
3. Ignore unknown services with warning

---

## Design Principles

* NOT all services are plugins
* Core services define runtime identity
* Optional services extend capabilities
* Configuration MUST NOT control core service availability

---

## Error Model

### Core Services

* MUST always exist
* MAY throw at execution time
* MUST provide explicit and actionable error messages

Example:

* TLS/SSL errors in UrlFetchApp must explain environment issues

### Optional Services

* MAY not exist
* Access without config MUST throw clearly

---

## Plain JS Mode

* Core services MUST still be available
* Optional services MUST NOT be loaded

---

## Anti-Drift Rule (CRITICAL)

If you modify:

* architecture.md
* invariants.md
* api-contracts.md
* README files

You MUST verify alignment with this document.

---

## References

This document is referenced by:

* .agents/context/*
* docs/architecture.md
* README.md

Do NOT duplicate logic elsewhere.
