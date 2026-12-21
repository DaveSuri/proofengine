const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function runCliInitTests() {
  console.log('=== CLI `proofengine init` Verification ===\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pe-init-test-'));
  const cliBin = path.resolve(__dirname, '../packages/cli/dist/index.js');

  try {
    // Seed an existing .cursor/mcp.json with another server to verify non-destructive merge
    fs.mkdirSync(path.join(tmpDir, '.cursor'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { otherServer: { command: 'echo', args: ['ok'] } } }, null, 2),
      'utf8',
    );

    const out = execFileSync(process.execPath, [cliBin, 'init', '--dir', tmpDir, '--ci', '--json'], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.files.length, 7);

    const cursorMcp = JSON.parse(fs.readFileSync(path.join(tmpDir, '.cursor', 'mcp.json'), 'utf8'));
    assert.ok(cursorMcp.mcpServers.otherServer, 'Existing MCP server entry must be preserved');
    assert.deepEqual(cursorMcp.mcpServers.proofengine, {
      command: 'npx',
      args: ['-y', '@proofengine/mcp-server'],
    });

    const claudeMcp = JSON.parse(fs.readFileSync(path.join(tmpDir, '.mcp.json'), 'utf8'));
    assert.deepEqual(claudeMcp.mcpServers.proofengine, {
      command: 'npx',
      args: ['-y', '@proofengine/mcp-server'],
    });

    for (const rel of [
      '.cursor/rules/proofengine.mdc',
      '.windsurfrules',
      'AGENTS.md',
      'CLAUDE.md',
      '.github/workflows/proofengine-ci.yml',
    ]) {
      assert.ok(fs.existsSync(path.join(tmpDir, rel)), `Expected ${rel} to exist`);
    }

    // Re-running init should be idempotent ('unchanged')
    const out2 = execFileSync(process.execPath, [cliBin, 'init', '--dir', tmpDir, '--ci', '--json'], {
      encoding: 'utf8',
    });
    const parsed2 = JSON.parse(out2);
    assert.ok(parsed2.files.every(f => f.status === 'unchanged'), 'Second init run should be idempotent');

    console.log('✔ CLI `proofengine init` created & merged all IDE/agent configs cleanly\n');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runCliInitTests();
