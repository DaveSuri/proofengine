# 08. From Knight Capital (\$440M in 45 Mins) to Vibe Coding: Why Unit Tests Aren’t Enough

**Target Platforms:** Dev.to, Medium, LinkedIn  
**Tags:** `fintech`, `softwareengineering`, `formalverification`, `ai`

---

Real-world automated money bugs aren't theoretical:
- **Knight Capital (2012):** A deprecated execution flag left active on one production server lost **\$440 million in 45 minutes** across 154 stocks—more than 4× the firm's prior-year net income.
- **Citigroup (2022):** A manual order-entry error without hard programmatic circuit-breakers sent \$1.4B in erroneous orders to European exchanges, resulting in a **\$48 million** trading loss and a **\$79 million** UK regulatory fine.
- **Uber Surge Glitches:** Edge-case pricing calculations billed riders **CA\$18,518 (~\$14,000 USD)** in Toronto and nearly **\$30,000** in Philadelphia for routine short trips.

Unit tests check 3–5 examples a developer already thought of. **ProofEngine** compiles TypeScript billing logic into SMT-LIB2 and lets **Z3** test *every* input combination in milliseconds before code ships.

**Try it live:** https://proofengine-studio-production.up.railway.app/#studio

## Sources & Verification
- Knight Capital (2012, \$440M in 45 minutes): Forbes / SEC historical reporting.
- Citigroup (May 2022, \$48M trading loss + \$79M UK fine): Banking Dive / Protecht Group.
- Uber Toronto CA\$18,518 surge glitch: FOX 5 DC reporting.
- Runaway loop & pricing bound proofs verified in [`test/disasters.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/disasters.test.js).
