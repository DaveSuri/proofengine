# 10. Auto-Connecting ProofEngine Across Cursor, Claude Code, Windsurf, and CI in 1 Second

**Target Platforms:** Dev.to, Hashnode, GitHub  
**Tags:** `cursor`, `claudecode`, `windsurf`, `mcp`, `dx`

---

Setting up AI coding guardrails shouldn't require copying 5 config files by hand. With **`@proofengine/cli`**, one command configures every major AI coding editor in your repository:

```bash
npx @proofengine/cli init
```

This safely creates or merges:
- `.cursor/mcp.json` + `.cursor/rules/proofengine.mdc` (**Cursor**)
- `.mcp.json` + `CLAUDE.md` (**Claude Code**)
- `.windsurfrules` (**Windsurf**)
- `AGENTS.md` (**Codex / Antigravity**)
- Add `--ci` to also scaffold `.github/workflows/proofengine-ci.yml`!

When any developer opens the repo, their AI editor automatically detects ProofEngine's MCP server (`@proofengine/mcp-server`) and verifies Stripe/Razorpay billing code before shipping.

**GitHub:** https://github.com/DaveSuri/proofengine  
**Live Studio:** https://proofengine-studio-production.up.railway.app/#studio

## Sources & Verification
- Implemented in [`packages/cli/src/index.ts`](https://github.com/DaveSuri/proofengine/blob/main/packages/cli/src/index.ts) and verified in [`test/cli-init.test.js`](https://github.com/DaveSuri/proofengine/blob/main/test/cli-init.test.js).
