# 07. Sales Tax Nexus Traps: Catching Silent 0% Tax Fallbacks Before Audit Season

**Target Platforms:** Dev.to, Hashnode, Medium  
**Tags:** `tax`, `saas`, `compliance`, `typescript`, `z3`

---

When developers quickly prompt an AI for sales-tax logic, it often writes explicit checks for a couple of states (`CA`, `NY`) and ends with `return 0;` as a fallback. If `destinationInTaxableNexus` is true for another nexus state, the checkout silently collects `0%` tax—leaving the company liable for uncollected tax.

## Verified Counterexample (`test/disasters.test.js`)

```ts
// @proofengine:boundary destination_in_taxable_nexus == 1
// @proofengine:boundary is_california in [0, 1]
// @proofengine:invariant tax_rate > 0
```

Z3 immediately catches the silent fallback (`VIOLATION / SAT`):

```json
{
  "inputs": { "destinationInTaxableNexus": 1, "isCalifornia": 0 },
  "computed": { "taxRate": 0 },
  "drift": -0.01
}
```

Enforcing a default nexus statutory floor when `destinationInTaxableNexus === 1` proves **`PROVEN (UNSAT)`**.

**Try Preset 4 (Sales Tax Nexus) live:** https://proofengine-studio-production.up.railway.app/#studio

## Sources & Verification
- Verified in [`test/disasters.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/disasters.test.js) (Vibe Coder #2 scenario).
