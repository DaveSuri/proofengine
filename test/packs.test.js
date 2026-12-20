const assert = require('node:assert/strict');
const { INVARIANT_PACKS } = require('../packages/core/dist/index.js');
const { verifyFile, verifyProofJWT } = require('../packages/solver-api/dist/index.js');

async function runPacksTests() {
  console.log('=== Financial Invariant Packs Verification (Multi-Currency, Marketplace Splits, Usage Metering) ===\n');

  const targetIds = [
    'multi-currency-jpy-bhd',
    'stripe-connect-razorpay-split',
    'usage-based-metering',
  ];

  for (const id of targetIds) {
    const pack = INVARIANT_PACKS.find(p => p.id === id);
    assert.ok(pack, `Missing invariant pack: ${id}`);

    const buggyRes = await verifyFile({
      filePath: `${id}-buggy.ts`,
      source: pack.buggyExample,
      skipQuota: true,
    });
    assert.equal(
      buggyRes.overallStatus,
      'SOME_VIOLATIONS',
      `Expected ${id} buggyExample to trigger VIOLATION (SAT), got ${buggyRes.overallStatus}`,
    );

    const fixedRes = await verifyFile({
      filePath: `${id}-fixed.ts`,
      source: pack.fixedExample,
      skipQuota: true,
    });
    assert.equal(
      fixedRes.overallStatus,
      'ALL_PROVEN',
      `Expected ${id} fixedExample to prove PROVEN (UNSAT), got ${fixedRes.overallStatus}`,
    );
    assert.ok(fixedRes.results[0].proofJwt, `Expected proof.jwt for ${id}`);
    assert.ok(verifyProofJWT(fixedRes.results[0].proofJwt), `Invalid proof.jwt for ${id}`);

    console.log(`✔ [${id}] Buggy -> VIOLATION (SAT) | Fixed -> PROVEN (UNSAT)`);
  }

  console.log('\n✔ ALL INVARIANT PACKS VERIFIED (100% assertions succeeded)\n');
}

runPacksTests().catch(err => {
  console.error('Invariant Packs Test FAILED:', err);
  process.exit(1);
});
