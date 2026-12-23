# ProofEngine Quickstart & API Key Guide

You just generated your `PROOFENGINE_API_KEY` (`pe_live_...`). Here is how to use ProofEngine in your browser, IDE, terminal, and GitHub CI in under 2 minutes.

---

## 1. Test Live in the Browser Studio
1. Open https://proofengine-studio-production.up.railway.app/#studio
2. Pick one of the 4 disaster presets (`Stripe Proration`, `Coupon Clamp`, `Webhook Retry`, `Sales Tax Nexus`) or paste your own TypeScript/JS billing function.
3. Click **▶ Verify with Z3** to get an exact `VIOLATION (SAT)` counterexample or a **`PROVEN (UNSAT)`** Ed25519 `proof.jwt` certificate.

---

## 2. Auto-Connect Your AI Coding IDE (Cursor, Claude Code, Windsurf, Codex)
Run one command inside your project repository:

```bash
npx @proofengine/cli init
```

This creates or merges:
- `.cursor/mcp.json` & `.cursor/rules/proofengine.mdc` (**Cursor**)
- `.mcp.json` & `CLAUDE.md` (**Claude Code**)
- `.windsurfrules` (**Windsurf**)
- `AGENTS.md` (**Codex / Antigravity**)

When you reopen the repo, your AI editor automatically prompts you to enable the `proofengine` MCP server (`npx -y @proofengine/mcp-server`).

---

## 3. Run in Your Terminal & GitHub Actions CI

### Local Terminal
```bash
export PROOFENGINE_API_KEY="pe_live_your_key_here"
npx @proofengine/cli verify src/billing/proration.ts
```

### GitHub Actions Merge Gate
1. In your GitHub repo, go to **Settings → Secrets and variables → Actions → New repository secret**.
2. Add `PROOFENGINE_API_KEY` with your `pe_live_...` key.
3. Add `.github/workflows/proofengine-ci.yml` (or run `npx @proofengine/cli init --ci`):

```yaml
name: ProofEngine Verification Gate
on: [pull_request]
jobs:
  verify-invariants:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      - run: npx -y @proofengine/cli verify ./src/billing/proration.ts
        env:
          PROOFENGINE_API_KEY: ${{ secrets.PROOFENGINE_API_KEY }}
```

---

## 4. Call the Hosted REST API Directly

### Verify Code (`POST /api/verify`)
```bash
curl -X POST https://proofengine-studio-production.up.railway.app/api/verify \
  -H "Content-Type: application/json" \
  -H "x-api-key: $PROOFENGINE_API_KEY" \
  -d '{
    "filePath": "checkout.ts",
    "source": "// @proofengine:boundary base_price == 2900\n// @proofengine:boundary discount in [0, 5000]\nexport function calc(basePrice: number, discount: number) {\n  const finalPrice = Math.max(0, basePrice - discount);\n  // @proofengine:invariant final_price >= 0\n  return finalPrice;\n}"
  }'
```

### Check Quota (`GET /api/quota`)
```bash
curl https://proofengine-studio-production.up.railway.app/api/quota \
  -H "x-api-key: $PROOFENGINE_API_KEY"
```

---

## 5. Verify Signed `proof.jwt` Certificates (Auditors & CI)
Every `PROVEN (UNSAT)` result returns an **Ed25519 (`EdDSA`) `proof.jwt`**.

- **Public JWKS Key:** https://proofengine-studio-production.up.railway.app/.well-known/jwks.json
- **Verify via API:**
  ```bash
  curl -X POST https://proofengine-studio-production.up.railway.app/api/proof/verify \
    -H "Content-Type: application/json" \
    -d '{"token":"<YOUR_PROOF_JWT>"}'
  ```

---

## 6. Security Best Practices
- Keep your `pe_live_...` key in `.env` (gitignored) or GitHub Repository Secrets—never commit it to source control.
- Upgrade anytime in the Studio (**Authorize Dev Pro — \$49/mo**) for 500 monthly verifications and CI/MCP team enforcement.
