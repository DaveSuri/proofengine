# 01. Catching Stripe Proration & Coupon Bugs in Cursor with MCP

**Target Platforms:** Dev.to, Hashnode, Medium  
**Tags:** `cursor`, `mcp`, `stripe`, `typescript`, `formalverification`

---

AI coding editors like Cursor and Claude Code can scaffold a Stripe billing handler in seconds—but standard unit tests only check 3–5 happy-path inputs. Subtle rounding drift and negative-discount bugs hide in the remaining thousands of day, seat, and coupon combinations.

Here is how to connect **ProofEngine** (`@proofengine/mcp-server`) to Cursor so your AI agent mathematically proves your billing code with the **Z3 theorem prover** before finishing an edit.

---

## 1. The Real-World Bug: Per-Seat `Math.floor()` Proration Drift

Consider a standard mid-cycle Stripe seat-change proration calculation (`annualSeatPriceCents = 120000`, `discountRate = 0.175`, so `netSeatPriceCents = 99000`):

```ts
// @proofengine:boundary remaining_days in [1, 364]
// @proofengine:boundary seats in [2, 100]
// @proofengine:boundary annual_seat_price_cents == 120000
// @proofengine:boundary discount_rate == 0.175

export function createMidCycleProrationAdjustment(
  remainingDays: number,
  seats: number,
  annualSeatPriceCents: number,
  discountRate: number,
) {
  const netSeatPriceCents = annualSeatPriceCents * (1 - discountRate);
  const expectedInvoiceAmount = Math.round(seats * netSeatPriceCents);

  // BUG: floors per-seat credit and per-seat balance before multiplying by seats
  const perSeatUnusedCredit = Math.floor((remainingDays / 365) * netSeatPriceCents);
  const totalCredits = seats * perSeatUnusedCredit;

  const perSeatUsedBalance = Math.floor(((365 - remainingDays) / 365) * netSeatPriceCents);
  const balanceDue = seats * perSeatUsedBalance;

  // @proofengine:invariant total_credits + balance_due == expected_invoice_amount
  return { totalCredits, balanceDue, expectedInvoiceAmount };
}
```

### Verified Z3 Output (`VIOLATION / SAT`)
When ProofEngine compiles this function to SMT-LIB2 and negates the invariant in Z3 (verified in `test/disasters.test.js`), Z3 immediately finds a counterexample:

```json
{
  "inputs": { "remainingDays": 244, "seats": 7, "seatPrice": 120000, "discount": 0.175 },
  "computed": {
    "netSeatPrice": 99000,
    "expectedInvoiceAmount": 693000,
    "perSeatCredit": 66180,
    "totalCredits": 463260,
    "perSeatBalance": 32819,
    "balanceDue": 229733,
    "drift": -7
  },
  "drift": -7
}
```

---

## 2. The Mathematical Fix (Aggregate Integer-Cents Conservation)

```ts
const totalCredits = Math.round((remainingDays / 365) * expectedInvoiceAmount);
const balanceDue = expectedInvoiceAmount - totalCredits;
```

Z3 returns **`PROVEN (UNSAT)`** across all `remainingDays in [1, 364]` and `seats in [2, 100]` and emits a signed **Ed25519 `proof.jwt`** verifiable at `/.well-known/jwks.json`.

---

## 3. Add ProofEngine to Cursor in 1 Command

```bash
npx @proofengine/cli init
```

Or add `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "proofengine": {
      "command": "npx",
      "args": ["-y", "@proofengine/mcp-server"]
    }
  }
}
```

**Try it live without setup:** https://proofengine-studio-production.up.railway.app/#studio  
**GitHub & Docs:** https://github.com/DaveSuri/proofengine

---

## Sources & Verification
- Counterexample & `UNSAT` proof verified directly in [ProofEngine `test/disasters.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/disasters.test.js) and [src/billing/proration.ts](https://github.com/DaveSuri/proofengine/blob/main/src/billing/proration.ts).
