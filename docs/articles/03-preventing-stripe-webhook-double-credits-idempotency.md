# 03. Preventing Stripe Webhook Double-Credits with Z3 Idempotency Proofs

**Target Platforms:** Dev.to, Hashnode, Medium  
**Tags:** `webhooks`, `stripe`, `idempotency`, `nodejs`, `z3`

---

Payment gateways retry webhooks automatically on network timeouts or `5xx` responses. If your handler updates a customer's wallet balance before checking an idempotency lock, a single retry doubles the credit.

## Verified Counterexample (`test/disasters.test.js`)

```ts
// @proofengine:boundary state >= 0
// @proofengine:boundary top_up_amount > 0
// @proofengine:boundary event_id > 0

export function handleWebhookTopUp(state: number, topUpAmount: number, eventId: number) {
  const stateAfterOnce = state + topUpAmount;
  const stateAfterRetry = stateAfterOnce + topUpAmount;
  const drift = stateAfterRetry - stateAfterOnce;

  // @proofengine:invariant f(state, event_id) == f(f(state, event_id), event_id)
  return { stateAfterOnce, stateAfterRetry, drift };
}
```

Z3 returns **`VIOLATION (SAT)`**:

```json
{
  "inputs": { "state": 0, "topUpAmount": 0.25, "eventId": 0.25 },
  "computed": { "stateAfterOnce": 0.25, "stateAfterRetry": 0.5, "drift": 0.25 },
  "drift": 0.25
}
```

Guarding the retry path with `alreadyProcessed ? stateAfterOnce : ...` proves **`PROVEN (UNSAT)`** with zero drift across retries.

**Live Z3 Studio (Preset 3 — Webhook Retry):** https://proofengine-studio-production.up.railway.app/#studio

## Sources & Verification
- Verified in [`test/disasters.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/disasters.test.js) (Enterprise #2 scenario).
