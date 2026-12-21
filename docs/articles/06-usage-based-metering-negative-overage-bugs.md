# 06. Usage-Based Metering Bugs: Why Under-Quota Customers Get Accidental Refunds

**Target Platforms:** Dev.to, Hashnode, r/SaaS  
**Tags:** `metering`, `saas`, `billing`, `typescript`, `z3`

---

AI-generated usage-based billing often computes overages as:

```ts
const overageUnits = totalUsage - includedUnits;
const totalBillCents = basePlanCents + overageUnits * unitOverageCents;
```

When a customer uses *fewer* units than their included quota (`totalUsage < includedUnits`), `overageUnits` goes negative and silently subtracts money from `basePlanCents`!

## Verified Z3 Proof (`test/packs.test.js`)

With ProofEngine's `usage-based-metering` pack (`total_usage in [0, 2000]`, `included_units == 500`, `base_plan_cents == 4900`, invariant `total_bill_cents >= base_plan_cents`), Z3 immediately flags the missing clamp (`VIOLATION / SAT`) and proves:

```ts
const overageUnits = Math.max(0, totalUsage - includedUnits);
```

as **`PROVEN (UNSAT)`** across the entire `[0, 2000]` range.

## Sources & Verification
- Verified in [`packages/core/src/packs.ts`](https://github.com/DaveSuri/proofengine/blob/main/packages/core/src/packs.ts) (`usage-based-metering`) and [`test/packs.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/packs.test.js).
