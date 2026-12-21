# ProofEngine Verification Policy

Whenever you generate, edit, or review financial, billing, Stripe, Razorpay, proration, coupon, tax, refund, or ledger code in this workspace:

1. **Require Mathematical Invariants:** Add `// @proofengine:boundary ...` and `// @proofengine:invariant ...` annotations to every monetary or balance calculation.
2. **Verify Before Declaring Done:** Run `verify_financial_invariants` (via the `proofengine` MCP server) or `npx @proofengine/cli verify <file>` to prove the invariant with Z3 (`UNSAT`).
3. **Fix Counterexamples Deterministically:** If Z3 returns `VIOLATION (SAT)`, inspect `{ inputs, computed, drift }` and refactor until Z3 returns `PROVEN (UNSAT)`.
