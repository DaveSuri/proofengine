#!/usr/bin/env node
require('dotenv').config();
const http = require('node:http');
const Razorpay = require('razorpay');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {
  verifyFile,
  getQuota,
  getAllQuotas,
  getQuotaFileLocation,
  resetQuota,
  purchaseSubscription,
  upgradeWorkspaceTier,
  createRazorpayOrder,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
  getPublicJWKS,
  verifyProofJWT,
} = require('./packages/solver-api/dist/index.js');

const PORT = Number(process.env.PORT || 4321);
const USERS_FILE =
  process.env.PROOFENGINE_USERS_FILE ||
  path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || os.tmpdir(), 'proofengine-users.json');
const STATS_FILE =
  process.env.PROOFENGINE_STATS_FILE ||
  path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || path.dirname(USERS_FILE), 'proofengine-stats.json');

function loadUsers() {
  try {
    if (fs.existsSync(USERS_FILE)) {
      return JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
    }
  } catch {
    // ignore
  }
  return {};
}

function saveUsers(users) {
  try {
    fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf-8');
  } catch {
    // ignore
  }
}

function defaultStats() {
  return {
    startedAt: new Date().toISOString(),
    lastVerifiedAt: null,
    totalRequests: 0,
    totalInvariantsProven: 0,
    totalViolationsCaught: 0,
    totalDurationMs: 0,
    byOverallStatus: {
      ALL_PROVEN: 0,
      SOME_VIOLATIONS: 0,
      NO_INVARIANTS: 0,
      QUOTA_EXCEEDED: 0,
      ERROR: 0,
    },
  };
}

function loadStats() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATS_FILE, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        const base = defaultStats();
        return {
          ...base,
          ...parsed,
          byOverallStatus: { ...base.byOverallStatus, ...(parsed.byOverallStatus || {}) },
        };
      }
    }
  } catch {
    // ignore
  }
  return defaultStats();
}

function saveStats(stats) {
  try {
    fs.mkdirSync(path.dirname(STATS_FILE), { recursive: true });
    fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2), 'utf-8');
  } catch {
    // ignore
  }
}

function recordVerificationStat(result) {
  const stats = loadStats();
  stats.totalRequests += 1;
  stats.lastVerifiedAt = new Date().toISOString();
  if (result && typeof result === 'object') {
    const status = String(result.overallStatus || 'ERROR');
    stats.byOverallStatus[status] = (stats.byOverallStatus[status] || 0) + 1;
    stats.totalInvariantsProven += Number(result.provenCount || 0);
    stats.totalViolationsCaught += Number(result.violationCount || 0);
    stats.totalDurationMs += Number(result.totalDurationMs || 0);
  } else {
    stats.byOverallStatus.ERROR += 1;
  }
  saveStats(stats);
}

function isAuthorizedAdmin(req) {
  const configured = String(process.env.PROOFENGINE_ADMIN_SECRET || '').trim();
  if (!configured) return { configured: false, authorized: false };
  const headerSecret = String(req.headers['x-admin-secret'] || '').trim();
  const authHeader = String(req.headers['authorization'] || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const candidate = headerSecret || bearer;
  if (!candidate) return { configured: true, authorized: false };
  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length) return { configured: true, authorized: false };
  return { configured: true, authorized: crypto.timingSafeEqual(a, b) };
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

function resolveUserFromReq(req) {
  const apiKeyHeader = req.headers['x-api-key'];
  const authHeader = req.headers['authorization'] || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = (apiKeyHeader || bearer || '').trim();
  if (!token) return null;

  const users = loadUsers();
  for (const u of Object.values(users)) {
    if (u.apiKey === token || u.sessionToken === token) {
      return u;
    }
  }
  return null;
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readBody(req) {
  const raw = await readRawBody(req);
  try {
    return JSON.parse(raw.toString('utf8') || '{}');
  } catch {
    return {};
  }
}

function getRequestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

function recordUserSubscription(workspaceId, apiKey, tier, stripeCustomerId, sessionId) {
  const users = loadUsers();
  let updated = false;
  for (const userRecord of Object.values(users)) {
    if (
      (workspaceId && userRecord.workspaceId === workspaceId) ||
      (apiKey && userRecord.apiKey === apiKey)
    ) {
      userRecord.tier = tier;
      if (stripeCustomerId) userRecord.stripeCustomerId = stripeCustomerId;
      if (sessionId) userRecord.lastCheckoutSessionId = sessionId;
      userRecord.upgradedAt = new Date().toISOString();
      updated = true;
    }
  }
  if (updated) saveUsers(users);
}

function getClientWorkspaceId(req, user) {
  if (user && user.workspaceId) return user.workspaceId;
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = fwd || (req.socket && req.socket.remoteAddress) || 'anonymous';
  return 'guest_' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 12);
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const pathname = parsedUrl.pathname;

  if (req.method === 'GET' && pathname === '/') {
    try {
      const htmlPath = path.join(__dirname, 'public', 'index.html');
      const html = fs.readFileSync(htmlPath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Landing page not found: ' + String(err));
    }
    return;
  }

  if (req.method === 'GET' && (pathname === '/docs/quickstart' || pathname === '/quickstart')) {
    try {
      const qPath = path.join(__dirname, 'public', 'quickstart.html');
      const html = fs.readFileSync(qPath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Quickstart not found: ' + String(err));
    }
    return;
  }

  // Public Ed25519 JWKS endpoint for verifying proof.jwt attestations
  if (req.method === 'GET' && pathname === '/.well-known/jwks.json') {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300',
    });
    res.end(JSON.stringify(getPublicJWKS(), null, 2));
    return;
  }

  // Standard /llms.txt discovery file for AI coding assistants & LLM crawlers
  if (req.method === 'GET' && (pathname === '/llms.txt' || pathname === '/llms-full.txt')) {
    try {
      const llmsPath = path.join(__dirname, 'llms.txt');
      const content = fs.readFileSync(llmsPath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(content);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('llms.txt not found');
    }
    return;
  }

  // Standard /robots.txt for search & AI crawlers
  if (req.method === 'GET' && pathname === '/robots.txt') {
    const origin = getRequestOrigin(req);
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(
      [
        'User-agent: *',
        'Allow: /',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
      ].join('\n'),
    );
    return;
  }

  // Standard /sitemap.xml for Google, Bing & AI search indexing
  if (req.method === 'GET' && pathname === '/sitemap.xml') {
    const origin = getRequestOrigin(req);
    const today = new Date().toISOString().slice(0, 10);
    const urls = [
      { loc: `${origin}/`, priority: '1.0', changefreq: 'weekly' },
      { loc: `${origin}/docs/quickstart`, priority: '0.9', changefreq: 'weekly' },
      { loc: `${origin}/llms.txt`, priority: '0.8', changefreq: 'weekly' },
      { loc: `${origin}/.well-known/mcp.json`, priority: '0.8', changefreq: 'weekly' },
      { loc: `${origin}/.well-known/jwks.json`, priority: '0.7', changefreq: 'monthly' },
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map(
        u =>
          `  <url>\n    <loc>${u.loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`,
      )
      .join('\n')}\n</urlset>\n`;
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    res.end(xml);
    return;
  }

  // Standard /.well-known/mcp.json discovery endpoint
  if (req.method === 'GET' && pathname === '/.well-known/mcp.json') {
    const origin = getRequestOrigin(req);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        {
          name: 'ProofEngine',
          description:
            'Deterministic Z3 SMT symbolic verification for AI-generated financial, Stripe billing, proration, coupon, tax, and ledger code.',
          homepage: origin,
          repository: 'https://github.com/DaveSuri/proofengine',
          jwks_uri: `${origin}/.well-known/jwks.json`,
          llms_txt: `${origin}/llms.txt`,
          mcpServers: {
            proofengine: {
              command: 'npx',
              args: ['-y', '@proofengine/mcp-server'],
            },
          },
          tools: [
            'verify_financial_invariants',
            'scan_financial_code',
            'check_quota',
            'purchase_verification_subscription',
          ],
        },
        null,
        2,
      ),
    );
    return;
  }

  // Public proof.jwt verification endpoint
  if (req.method === 'POST' && pathname === '/api/proof/verify') {
    const parsed = await readBody(req);
    const token = String(parsed.token || parsed.proofJwt || '').trim();
    const payload = token ? verifyProofJWT(token) : null;
    if (!payload) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ valid: false, error: 'Invalid or expired proof.jwt signature.' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ valid: true, payload }, null, 2));
    return;
  }

  // POST /api/webhooks/razorpay (must read raw Buffer for X-Razorpay-Signature HMAC verification)
  if (req.method === 'POST' && pathname === '/api/webhooks/razorpay') {
    const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'RAZORPAY_WEBHOOK_SECRET is not configured on the server.' }));
      return;
    }

    const rawBody = await readRawBody(req);
    const sigHeader = req.headers['x-razorpay-signature'];
    const verification = verifyRazorpayWebhookSignature(
      rawBody,
      Array.isArray(sigHeader) ? sigHeader[0] : sigHeader,
      webhookSecret,
    );

    if (!verification.valid || !verification.event) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: verification.error || 'Invalid webhook signature' }));
      return;
    }

    const event = verification.event;
    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      const payment = event.payload && event.payload.payment && event.payload.payment.entity;
      const order = event.payload && event.payload.order && event.payload.order.entity;
      const notes = (payment && payment.notes) || (order && order.notes) || {};
      const wsId = notes.workspaceId;
      const tier = notes.tier === 'enterprise' ? 'enterprise' : 'dev-pro';
      const apiKey = notes.apiKey;
      const txnId = (payment && payment.id) || (order && order.id);
      if (wsId) {
        upgradeWorkspaceTier(wsId, tier, txnId);
        recordUserSubscription(wsId, apiKey, tier, payment && payment.email, txnId);
      }
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ received: true, event: event.event }));
    return;
  }

  // POST /api/auth/signup
  if (req.method === 'POST' && pathname === '/api/auth/signup') {
    const { name, email, password } = await readBody(req);
    if (!email || !password) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Email and password are required.' }));
      return;
    }
    const cleanEmail = String(email).toLowerCase().trim();
    const users = loadUsers();
    if (users[cleanEmail]) {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'An account with this email already exists.' }));
      return;
    }
    const id = crypto.randomBytes(8).toString('hex');
    const salt = crypto.randomBytes(16).toString('hex');
    const apiKey = 'pe_live_' + crypto.randomBytes(16).toString('hex');
    const workspaceId = 'user_' + id;
    const userRecord = {
      id,
      name: name || cleanEmail.split('@')[0],
      email: cleanEmail,
      salt,
      passwordHash: hashPassword(String(password), salt),
      apiKey,
      workspaceId,
      createdAt: new Date().toISOString(),
    };
    users[cleanEmail] = userRecord;
    saveUsers(users);
    const quota = getQuota(workspaceId);
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        {
          status: 'CREATED',
          user: {
            id: userRecord.id,
            name: userRecord.name,
            email: userRecord.email,
            apiKey: userRecord.apiKey,
            workspaceId: userRecord.workspaceId,
          },
          quota,
        },
        null,
        2,
      ),
    );
    return;
  }

  // POST /api/auth/login
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    const { email, password } = await readBody(req);
    const cleanEmail = String(email || '').toLowerCase().trim();
    const users = loadUsers();
    const userRecord = users[cleanEmail];
    if (!userRecord || hashPassword(String(password || ''), userRecord.salt) !== userRecord.passwordHash) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid email or password.' }));
      return;
    }
    const quota = getQuota(userRecord.workspaceId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        {
          status: 'AUTHENTICATED',
          user: {
            id: userRecord.id,
            name: userRecord.name,
            email: userRecord.email,
            apiKey: userRecord.apiKey,
            workspaceId: userRecord.workspaceId,
          },
          quota,
        },
        null,
        2,
      ),
    );
    return;
  }

  // GET /api/auth/me
  if (req.method === 'GET' && pathname === '/api/auth/me') {
    if (req.method === 'GET' && pathname === '/api/admin/stats') {
    const auth = isAuthorizedAdmin(req);
    if (!auth.configured) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'PROOFENGINE_ADMIN_SECRET is not configured on this server.' }));
      return;
    }
    if (!auth.authorized) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    const users = loadUsers();
    const userList = Object.values(users);
    const userByTier = { free: 0, 'dev-pro': 0, enterprise: 0 };
    for (const u of userList) {
      const t = u.tier || 'free';
      userByTier[t] = (userByTier[t] || 0) + 1;
    }
    const recentUsers = [...userList]
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 10)
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        workspaceId: u.workspaceId,
        tier: u.tier || 'free',
        createdAt: u.createdAt || null,
        upgradedAt: u.upgradedAt || null,
      }));

    const allQuotas = getAllQuotas();
    const quotaEntries = Object.values(allQuotas);
    const wsByTier = { free: 0, 'dev-pro': 0, enterprise: 0 };
    let registeredWorkspaces = 0;
    let guestWorkspaces = 0;
    let totalVerificationsThisMonth = 0;
    for (const q of quotaEntries) {
      const t = q.tier || 'free';
      wsByTier[t] = (wsByTier[t] || 0) + 1;
      if (String(q.workspaceId || '').startsWith('user_')) registeredWorkspaces += 1;
      else guestWorkspaces += 1;
      totalVerificationsThisMonth += Number(q.usedThisMonth || 0);
    }
    const topWorkspaces = [...quotaEntries]
      .sort((a, b) => Number(b.usedThisMonth || 0) - Number(a.usedThisMonth || 0))
      .slice(0, 10)
      .map((q) => ({
        workspaceId: q.workspaceId,
        tier: q.tier,
        usedThisMonth: q.usedThisMonth,
        monthlyLimit: q.monthlyLimit,
        unverifiedCount: q.unverifiedCount,
      }));

    const quotaFile = getQuotaFileLocation();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          storage: {
            volumeMountPath: process.env.RAILWAY_VOLUME_MOUNT_PATH || null,
            usersFile: { path: USERS_FILE, exists: fs.existsSync(USERS_FILE) },
            quotaFile: { path: quotaFile, exists: fs.existsSync(quotaFile) },
            statsFile: { path: STATS_FILE, exists: fs.existsSync(STATS_FILE) },
          },
          users: {
            total: userList.length,
            byTier: userByTier,
            recent: recentUsers,
          },
          workspaces: {
            total: quotaEntries.length,
            registered: registeredWorkspaces,
            guest: guestWorkspaces,
            byTier: wsByTier,
            totalVerificationsThisMonth,
            topWorkspaces,
          },
          verifications: loadStats(),
        },
        null,
        2,
      ),
    );
    return;
  }

  const user = resolveUserFromReq(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized. Provide x-api-key header.' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            apiKey: user.apiKey,
            workspaceId: user.workspaceId,
          },
          quota: getQuota(user.workspaceId),
        },
        null,
        2,
      ),
    );
    return;
  }

  if (req.method === 'GET' && pathname === '/api/admin/stats') {
    const auth = isAuthorizedAdmin(req);
    if (!auth.configured) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'PROOFENGINE_ADMIN_SECRET is not configured on this server.' }));
      return;
    }
    if (!auth.authorized) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    const users = loadUsers();
    const userList = Object.values(users);
    const userByTier = { free: 0, 'dev-pro': 0, enterprise: 0 };
    for (const u of userList) {
      const t = u.tier || 'free';
      userByTier[t] = (userByTier[t] || 0) + 1;
    }
    const recentUsers = [...userList]
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 10)
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        workspaceId: u.workspaceId,
        tier: u.tier || 'free',
        createdAt: u.createdAt || null,
        upgradedAt: u.upgradedAt || null,
      }));

    const allQuotas = getAllQuotas();
    const quotaEntries = Object.values(allQuotas);
    const wsByTier = { free: 0, 'dev-pro': 0, enterprise: 0 };
    let registeredWorkspaces = 0;
    let guestWorkspaces = 0;
    let totalVerificationsThisMonth = 0;
    for (const q of quotaEntries) {
      const t = q.tier || 'free';
      wsByTier[t] = (wsByTier[t] || 0) + 1;
      if (String(q.workspaceId || '').startsWith('user_')) registeredWorkspaces += 1;
      else guestWorkspaces += 1;
      totalVerificationsThisMonth += Number(q.usedThisMonth || 0);
    }
    const topWorkspaces = [...quotaEntries]
      .sort((a, b) => Number(b.usedThisMonth || 0) - Number(a.usedThisMonth || 0))
      .slice(0, 10)
      .map((q) => ({
        workspaceId: q.workspaceId,
        tier: q.tier,
        usedThisMonth: q.usedThisMonth,
        monthlyLimit: q.monthlyLimit,
        unverifiedCount: q.unverifiedCount,
      }));

    const quotaFile = getQuotaFileLocation();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          storage: {
            volumeMountPath: process.env.RAILWAY_VOLUME_MOUNT_PATH || null,
            usersFile: { path: USERS_FILE, exists: fs.existsSync(USERS_FILE) },
            quotaFile: { path: quotaFile, exists: fs.existsSync(quotaFile) },
            statsFile: { path: STATS_FILE, exists: fs.existsSync(STATS_FILE) },
          },
          users: {
            total: userList.length,
            byTier: userByTier,
            recent: recentUsers,
          },
          workspaces: {
            total: quotaEntries.length,
            registered: registeredWorkspaces,
            guest: guestWorkspaces,
            byTier: wsByTier,
            totalVerificationsThisMonth,
            topWorkspaces,
          },
          verifications: loadStats(),
        },
        null,
        2,
      ),
    );
    return;
  }

  const user = resolveUserFromReq(req);
  const workspaceId = getClientWorkspaceId(req, user);

  if (req.method === 'GET' && pathname === '/api/quota') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(getQuota(workspaceId), null, 2));
    return;
  }

  if (req.method === 'POST' && pathname === '/api/quota/reset') {
    if (process.env.NODE_ENV === 'production') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: 'Quota reset is disabled in production. Upgrade to Developer Pro to expand quota.',
        }),
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(resetQuota(workspaceId), null, 2));
    return;
  }

  // POST /api/verify-payment (and legacy /api/billing/razorpay/verify)
  if (
    req.method === 'POST' &&
    (pathname === '/api/verify-payment' || pathname === '/api/billing/razorpay/verify')
  ) {
    const parsed = await readBody(req);
    const orderId = String(parsed.razorpay_order_id || '').trim();
    const paymentId = String(parsed.razorpay_payment_id || '').trim();
    const signature = String(parsed.razorpay_signature || '').trim();
    const tier = parsed.tier === 'enterprise' ? 'enterprise' : 'dev-pro';

    if (!orderId || !paymentId || !signature) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ERROR',
          error: 'Missing required fields: razorpay_order_id, razorpay_payment_id, razorpay_signature.',
        }),
      );
      return;
    }

    if (!verifyRazorpayPaymentSignature(orderId, paymentId, signature)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ERROR', error: 'Invalid Razorpay payment signature.' }));
      return;
    }

    const wsId = parsed.workspaceId || workspaceId;
    const upgraded = upgradeWorkspaceTier(wsId, tier, paymentId);
    recordUserSubscription(wsId, user ? user.apiKey : undefined, tier, user ? user.email : undefined, paymentId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        {
          success: true,
          status: 'PAID',
          tier,
          quota: upgraded.quota,
          paymentId,
          orderId,
        },
        null,
        2,
      ),
    );
    return;
  }

  // POST /api/create-order (and /api/subscribe)
  if (
    req.method === 'POST' &&
    (pathname === '/api/create-order' || pathname === '/api/subscribe')
  ) {
    try {
      const parsed = await readBody(req);
      const tier = parsed.tier === 'enterprise' ? 'enterprise' : 'dev-pro';
      const targetWorkspace = parsed.workspaceId || workspaceId;
      const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
      const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

      if (pathname === '/api/create-order') {
        const amount =
          parsed.amount !== undefined
            ? Number(parsed.amount)
            : tier === 'enterprise'
              ? 49900
              : 4900;
        if (!Number.isFinite(amount) || amount < 100) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'ERROR', error: 'Minimum order amount is 100 minor units.' }));
          return;
        }
        if (!keyId || !keySecret) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'ERROR', error: 'Razorpay credentials not configured.' }));
          return;
        }
        const currency = String(parsed.currency || 'USD').toUpperCase();
        const quota = getQuota(targetWorkspace);
        const receipt = String(
          parsed.receipt || `pe_${quota.workspaceId}_${Date.now()}`.slice(0, 40),
        );
        const rzpClient = new Razorpay({ key_id: keyId, key_secret: keySecret });
        const order = await rzpClient.orders.create({
          amount: Math.round(amount),
          currency,
          receipt,
          notes: {
            workspaceId: quota.workspaceId,
            tier,
            apiKey: user ? user.apiKey : '',
            email: user ? user.email : '',
          },
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify(
            {
              mode: 'razorpay',
              key_id: keyId,
              keyId,
              order_id: order.id,
              orderId: order.id,
              amount: order.amount,
              currency: order.currency,
              tier,
              workspaceId: quota.workspaceId,
            },
            null,
            2,
          ),
        );
        return;
      }

      if (keyId && keySecret) {
        const order = await createRazorpayOrder({
          tier,
          workspaceId: targetWorkspace,
          userEmail: user ? user.email : undefined,
          userName: user ? user.name : undefined,
          apiKey: user ? user.apiKey : undefined,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(order, null, 2));
        return;
      }

      const sub = purchaseSubscription(
        tier,
        parsed.autoApprove !== false,
        targetWorkspace,
      );
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ mode: 'sandbox', ...sub }, null, 2));
    } catch (err) {
      const statusCode = err && err.statusCode === 401 ? 401 : 500;
      const msg = (err && err.error && err.error.description) || String(err);
      res.writeHead(statusCode, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ERROR', error: msg }));
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/api/verify') {
    try {
      const parsed = await readBody(req);
      const source = parsed.source || '';
      const result = await verifyFile({
        filePath: parsed.filePath || 'studio.ts',
        source,
        workspaceId,
        skipQuota: false,
      });
      recordVerificationStat(result);
      const statusCode = result.overallStatus === 'QUOTA_EXCEEDED' ? 402 : 200;
      res.writeHead(statusCode, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result, null, 2));
    } catch (err) {
      recordVerificationStat(null);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ERROR', message: String(err) }));
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(`\n  🚀 ProofEngine Localhost Studio (with User Signup & API Keys) running at: http://localhost:${PORT}\n`);
});
