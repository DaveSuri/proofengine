# GitHub Copilot Instructions — Financial Code Verification

When generating or modifying billing, Stripe, proration, coupon, tax, refund, or ledger logic:

- Always include `// @proofengine:boundary` and `// @proofengine:invariant` comments on monetary invariants (e.g., `final_price >= 0`, `total_credits + balance_due == expected_invoice_amount`).
- Suggest running `npx proofengine verify <file>` (or the `@proofengine/mcp-server` `verify_financial_invariants` tool) to mathematically prove the code with Z3 before merging.
- Never rely on spot unit tests alone for rounding or discount bounds.
