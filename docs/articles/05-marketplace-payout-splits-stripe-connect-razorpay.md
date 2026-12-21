# 05. Proving 3-Way Marketplace Payout Splits in Stripe Connect & Razorpay Route

**Target Platforms:** Dev.to, Hashnode, Medium  
**Tags:** `marketplace`, `stripe`, `razorpay`, `fintech`, `z3`

---

Marketplaces using Stripe Connect or Razorpay Route split every gross payment three ways:
1. **Platform fee** (`platformBps`)
2. **Gateway fee** (`gatewayBps`)
3. **Merchant payout**

If you round all three shares independently with `Math.floor()`, odd invoice amounts lose 1–2 minor units on every transaction—breaking ledger reconciliation.

## Verified Conservation Invariant (`test/packs.test.js`)

```ts
// @proofengine:boundary gross_amount in [100, 100000]
// @proofengine:boundary platform_bps == 1500
// @proofengine:boundary gateway_bps == 290
// @proofengine:invariant merchant_payout + platform_fee + gateway_fee == gross_amount

const platformFee = Math.floor((grossAmount * platformBps) / 10000);
const gatewayFee = Math.floor((grossAmount * gatewayBps) / 10000);
const merchantPayout = grossAmount - platformFee - gatewayFee;
```

Computing fees in integer minor units and assigning the exact remainder to `merchantPayout` guarantees `drift == 0` for every `grossAmount in [100, 100000]`, verified as **`PROVEN (UNSAT)`** in `test/packs.test.js`.

## Sources & Verification
- Verified in [`packages/core/src/packs.ts`](https://github.com/DaveSuri/proofengine/blob/main/packages/core/src/packs.ts) (`stripe-connect-razorpay-split`) and [`test/packs.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/packs.test.js).
