# 09. Cryptographic Proof for Billing Code: Signing Z3 Proofs with Ed25519 & JWKS

**Target Platforms:** Dev.to, Hashnode, Medium  
**Tags:** `cryptography`, `ed25519`, `soc2`, `ci`, `devops`

---

How do you prove to an auditor, CFO, or GitHub merge gate that a billing change was mathematically verified?

Every `PROVEN (UNSAT)` run in **ProofEngine** emits a signed **Ed25519 (`EdDSA`) `proof.jwt`** binding:
- `file_hash` (SHA-256 of the verified TypeScript source)
- `invariant_hash` (SHA-256 of the proven invariant)
- `solver: "z3"` and `status: "PROVEN"`

Anyone—including CI pipelines or compliance auditors—can verify the JWT offline using our public JWKS endpoint:

```bash
curl https://proofengine-studio-production.up.railway.app/.well-known/jwks.json
```

Or verify any token via API:

```bash
curl -X POST https://proofengine-studio-production.up.railway.app/api/proof/verify \
  -H 'Content-Type: application/json' \
  -d '{"token":"<proof.jwt>"}'
```

## Sources & Verification
- Implemented in [`packages/solver-api/src/proof-jwt.ts`](https://github.com/DaveSuri/proofengine/blob/main/packages/solver-api/src/proof-jwt.ts) and [`server.js`](https://github.com/DaveSuri/proofengine/blob/main/server.js), verified by `test/solver.test.js`.
