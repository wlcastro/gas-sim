# Git Conventions

## Purpose

Define a consistent and enforceable standard for commits, branches, and pull requests across the project.

These rules apply to BOTH:
- human contributors
- AI agents

---

# Core Principles

- CRITICAL: Consistency over preference
- CRITICAL: Atomic changes
- CRITICAL: One concern per commit
- HIGH: Readability of history
- HIGH: Traceability of changes

---

# Commits

## Format (Conventional Commits)

<type>(<scope>): <description>

### Allowed Types

- feat:     new feature
- fix:      bug fix
- refactor: code change without behavior change
- test:     tests added or modified
- docs:     documentation only
- chore:    tooling, config, maintenance

---

## Scope (RECOMMENDED)

Examples:

- feat(spreadsheet):
- fix(range):
- refactor(runtime):
- test(sync-bridge):
- docs(architecture):

Rules:
- Use domain-based scopes (not generic like "stuff")
- Keep it short and meaningful

---

## Description Rules

- MUST be imperative
  - ✅ "fix cache invalidation"
  - ❌ "fixed cache invalidation"

- MUST be concise
- MUST describe WHAT changed, not HOW

---

## Atomicity (CRITICAL)

- One commit = one functional change
- DO NOT mix:
  - code + docs
  - refactor + feature
  - multiple unrelated fixes

---

## Forbidden Patterns

- ❌ "update stuff"
- ❌ "fix bugs"
- ❌ commits with multiple unrelated changes
- ❌ mixing formatting + logic changes

---

# Branches

## Format

<type>/<short-description>

### Examples

- feat/url-fetch-app
- fix/value-cache-bug
- refactor/runtime-execution
- docs/write-model

---

## Rules

- Use kebab-case
- Keep short but descriptive
- One branch per logical change
- MUST match the commit intent

---

# Pull Requests (Recommended)

## Title

Same format as commit:

feat(runtime): add UrlFetchApp support

---

## Rules

- One PR per feature/fix
- MUST be reviewable in isolation
- MUST not mix concerns

---

# 🔥 AI Enforcement Rules (SSS LEVEL)

## General

- AI MUST follow ALL rules above strictly
- AI MUST NOT invent new commit formats
- AI MUST NOT skip scope unless impossible

---

## Commit Generation

When generating commits, AI MUST:

1. Infer correct type:
   - feature → feat
   - bug → fix
   - restructuring → refactor

2. Infer correct scope from:
   - module (runtime, spreadsheet, range, etc.)
   - or file path

3. Ensure atomicity:
   - If multiple concerns exist → SPLIT into multiple commits

---

## Branch Generation

AI MUST:

- Match branch type with commit type
- Use meaningful description
- Avoid generic names

---

## Conflict Resolution

If unsure:

- Prefer SMALLER commits
- Prefer MORE explicit naming
- NEVER group unrelated changes

---

## Absolute Constraints

- AI MUST NOT:
  - create vague commits
  - mix concerns
  - ignore scope
  - generate generic branch names

---

# Final Rule

If a generated commit or branch would reduce clarity, traceability, or consistency:

→ it MUST be rejected and rewritten.