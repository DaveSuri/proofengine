#!/usr/bin/env node
/**
 * ProofEngine Weekly Market Radar
 * Monitors Stripe, Razorpay, Z3, MCP SDK, and AI verification news,
 * then sends an email digest (via Resend if configured) and/or opens a GitHub Issue.
 */

const fs = require('node:fs');

async function fetchJson(url) {
  try {
    const headers = {
      'User-Agent': 'ProofEngine-Market-Radar/1.0',
      Accept: 'application/json',
    };
    if (process.env.GITHUB_TOKEN && url.includes('api.github.com')) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }
    const res = await fetch(url, { headers });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function getLatestRelease(repo, label) {
  const data = await fetchJson(`https://api.github.com/repos/${repo}/releases/latest`);
  if (!data || !data.tag_name) {
    return { label, repo, tag: 'N/A', date: '', url: `https://github.com/${repo}/releases`, notes: '' };
  }
  const bodySnippet = String(data.body || '')
    .replace(/\r?\n+/g, ' ')
    .trim()
    .slice(0, 220);
  return {
    label,
    repo,
    tag: data.tag_name,
    date: (data.published_at || '').slice(0, 10),
    url: data.html_url,
    notes: bodySnippet,
  };
}

async function getHackerNewsSignals() {
  const sinceSec = Math.floor(Date.now() / 1000) - 7 * 24 * 60 * 60;
  const query = encodeURIComponent('"formal verification" OR "Z3" OR "MCP server" OR "Stripe billing"');
  const url = `https://hn.algolia.com/api/v1/search_by_date?query=${query}&tags=story&numericFilters=created_at_i>${sinceSec}&hitsPerPage=5`;
  const data = await fetchJson(url);
  if (!data || !Array.isArray(data.hits)) return [];
  return data.hits.slice(0, 5).map(h => ({
    title: h.title,
    url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
    points: h.points || 0,
  }));
}

async function sendResendEmail(subject, markdownBody) {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const toEmail = (process.env.MARKET_RADAR_EMAIL || '').trim();
  const fromEmail = (process.env.MARKET_RADAR_FROM || 'ProofEngine Radar <onboarding@resend.dev>').trim();

  if (!apiKey || !toEmail) {
    console.log('RESEND_API_KEY or MARKET_RADAR_EMAIL not set; skipping direct email.');
    return false;
  }

  const html = `<pre style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; line-height: 1.5;">${markdownBody
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')}</pre>`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      subject,
      text: markdownBody,
      html,
    }),
  });

  if (!res.ok) {
    console.error('Resend email failed:', res.status, await res.text());
    return false;
  }
  console.log('Sent Market Radar email to', toEmail);
  return true;
}

async function main() {
  const [stripe, razorpay, z3, mcpSdk, hnStories] = await Promise.all([
    getLatestRelease('stripe/stripe-node', 'Stripe Node SDK'),
    getLatestRelease('razorpay/razorpay-node', 'Razorpay Node SDK'),
    getLatestRelease('Z3Prover/z3', 'Z3 Theorem Prover'),
    getLatestRelease('modelcontextprotocol/typescript-sdk', 'MCP TypeScript SDK'),
    getHackerNewsSignals(),
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const releases = [stripe, razorpay, z3, mcpSdk];

  const lines = [
    `# ProofEngine Market Radar (${today})`,
    '',
    '## 1. Core Ecosystem Releases',
    ...releases.map(
      r =>
        `- **${r.label}** (\`${r.repo}\`): **${r.tag}** (${r.date || 'unknown'}) — ${r.url}${
          r.notes ? `\n  > ${r.notes}...` : ''
        }`,
    ),
    '',
    '## 2. Top Hacker News / AI Coding Signals (Last 7 Days)',
    ...(hnStories.length
      ? hnStories.map(s => `- [${s.title}](${s.url}) (${s.points} pts)`)
      : ['- No major matching stories in the last 7 days.']),
    '',
    '## 3. Ready-to-Paste Prompt for Antigravity',
    '```text',
    `Review these latest ecosystem updates (${releases.map(r => `${r.label} ${r.tag}`).join(', ')}) and update ProofEngine's invariant packs, SDKs, or MCP server if any breaking changes or new billing/currency features were introduced.`,
    '```',
  ];

  const report = lines.join('\n');
  console.log(report);

  if (process.env.GITHUB_OUTPUT) {
    fs.writeFileSync('/tmp/market-radar-report.md', report, 'utf8');
  }

  await sendResendEmail(`ProofEngine Market Radar — ${today}`, report);
}

main().catch(err => {
  console.error('Market Radar failed:', err);
  process.exit(1);
});
