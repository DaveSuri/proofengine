# AGENTS.md — ProofEngine Verification Policy

Whenever you generate, edit, or review financial, billing, Stripe, proration, coupon, tax, refund, or ledger code in this workspace:

1. **Require Mathematical Invariants:** Add `// @proofengine:boundary ...` and `// @proofengine:invariant ...` annotations to every monetary or balance calculation.
2. **Verify Before Declaring Done:** Run `verify_financial_invariants` (via the `proofengine` MCP server) or `npm run verify -- <file>` to prove the invariant with Z3 (`UNSAT`).
3. **Fix Counterexamples Deterministically:** If Z3 returns `VIOLATION (SAT)`, inspect `{ inputs, computed, drift }` and refactor (e.g., aggregate integer-cents rounding, `Math.max(0, ...)` clamps, idempotency guards) until Z3 returns `PROVEN (UNSAT)` with a signed Ed25519 `proof.jwt`.
4. **Verify Publicly:** All `proof.jwt` attestations are signed with Ed25519 (`EdDSA`) and verifiable via `/.well-known/jwks.json`.
