# 04. Multi-Currency Billing Bugs: Why Hardcoding `* 100` Breaks JPY and BHD

**Target Platforms:** Dev.to, Hashnode, Medium  
**Tags:** `payments`, `razorpay`, `stripe`, `fintech`, `i18n`

---

Most Stripe and Razorpay tutorials multiply major currency amounts by `100` (`Math.round(amount * 100)`). That works for **USD** and **INR** (2 decimal places), but silently fails for:
- **Zero-decimal currencies** like **JPY** (Japanese Yen) and **KRW** (South Korean Won) → `* 100` overcharges by **100×**!
- **Three-decimal currencies** like **BHD** (Bahraini Dinar), **KWD** (Kuwaiti Dinar), and **OMR** (Omani Rial) → `* 100` undercharges by **10×** (should be `* 1000`).

## ProofEngine `multi-currency-jpy-bhd` Invariant Pack

In [`packages/core/src/packs.ts`](https://github.com/DaveSuri/proofengine/blob/main/packages/core/src/packs.ts), ProofEngine models ISO-4217 minor-unit multipliers:

```ts
const multiplier = currencyDecimals === 0 ? 1 : currencyDecimals === 3 ? 1000 : 100;
```

Z3 flags hardcoded `* 100` logic as **`VIOLATION (SAT)`** and proves the `currencyDecimals` branch as **`PROVEN (UNSAT)`** (verified in `test/packs.test.js`).

**Inspect via MCP:** Call `list_invariant_packs` with `packId: "multi-currency-jpy-bhd"` in `@proofengine/mcp-server`.

## Sources & Verification
- ISO 4217 currency minor units (`0`, `2`, `3` decimals) & ProofEngine pack verified in [`test/packs.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/packs.test.js).
