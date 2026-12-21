# 02. The "Infinite Coupon" Bug: How Stacked Discounts Turn a \$29 Checkout into -\$1.00

**Target Platforms:** Dev.to, Hashnode, r/SaaS  
**Tags:** `ecommerce`, `stripe`, `saas`, `typescript`, `security`

---

E-commerce and SaaS checkout flows frequently combine promo codes, loyalty points, and referral credits. When each discount helper looks clean in isolation, combining them without a zero-cent floor lets customers check out for a negative amount.

## Verified Counterexample (`test/disasters.test.js`)

```ts
// @proofengine:boundary base_price == 2900
// @proofengine:boundary coupon_discount in [0, 1000]
// @proofengine:boundary referral_credit in [0, 3000]

export function applyCouponAndReferral(
  basePrice: number,
  couponDiscount: number,
  referralCredit: number,
) {
  // BUG: missing Math.max(0, ...) clamp
  const finalPrice = basePrice - couponDiscount - referralCredit;

  // @proofengine:invariant final_charge >= 0
  return finalPrice;
}
```

Running Z3 via `npx @proofengine/cli verify` outputs **`VIOLATION (SAT)`**:

```json
{
  "inputs": { "basePrice": 2900, "couponDiscount": 0, "referralCredit": 2901 },
  "computed": { "finalPrice": -1 },
  "drift": -1
}
```

## The Fix

```ts
const finalPrice = Math.max(0, basePrice - couponDiscount - referralCredit);
```

Z3 proves **`PROVEN (UNSAT)`** for every `couponDiscount in [0, 1000]` and `referralCredit in [0, 3000]`.

**Test your checkout math live:** https://proofengine-studio-production.up.railway.app/#studio

## Sources & Verification
- Verified in [`test/disasters.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/disasters.test.js) (Vibe Coder #1 scenario).
