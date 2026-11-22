import { createHash, createHmac, timingSafeEqual } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export interface QuotaState {
  workspaceId: string;
  tier: 'free' | 'dev-pro' | 'enterprise';
  usedThisMonth: number;
  monthlyLimit: number;
  unverifiedCount: number;
  resetAt: number;
  priceUsd?: number;
}

const QUOTA_STORE = new Map<string, QuotaState>();

export const FREE_QUOTA = 10;
export const DEV_PRO_PRICE = 49.0;

function getQuotaFilePath(): string {
  return (
    process.env.PROOFENGINE_QUOTA_FILE ||
    path.join(os.tmpdir(), 'proofengine-workspace-quotas.json')
  );
}

function loadPersistedStore(): Record<string, QuotaState> {
  try {
    const file = getQuotaFilePath();
    if (fs.existsSync(file)) {
      const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (data && typeof data === 'object') {
        return data as Record<string, QuotaState>;
      }
    }
  } catch {
    // ignore read errors
  }
  return {};
}

function savePersistedStore(): void {
  try {
    const file = getQuotaFilePath();
    const existing = loadPersistedStore();
    for (const [k, v] of QUOTA_STORE.entries()) {
      existing[k] = v;
    }
    fs.writeFileSync(file, JSON.stringify(existing, null, 2), 'utf-8');
  } catch {
    // ignore write errors
  }
}

export function getWorkspaceId(): string {
  return (
    process.env.PROOFENGINE_WORKSPACE_ID ||
    'workspace_' + os.hostname() + '_' + process.cwd().replace(/[^a-zA-Z0-9]/g, '_')
  );
}

export function getQuota(workspaceId?: string): QuotaState {
  const id = workspaceId || getWorkspaceId();
  const persisted = loadPersistedStore();
  if (persisted[id]) {
    QUOTA_STORE.set(id, persisted[id]);
    return persisted[id];
  }
  if (!QUOTA_STORE.has(id)) {
    const initial: QuotaState = {
      workspaceId: id,
      tier: 'free',
      usedThisMonth: 0,
      monthlyLimit: FREE_QUOTA,
      unverifiedCount: 0,
      resetAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
      priceUsd: DEV_PRO_PRICE,
    };
    QUOTA_STORE.set(id, initial);
    savePersistedStore();
  }
  return QUOTA_STORE.get(id)!;
}

export function resetQuota(workspaceId?: string): QuotaState {
  const id = workspaceId || getWorkspaceId();
  const state: QuotaState = {
    workspaceId: id,
    tier: 'free',
    usedThisMonth: 0,
    monthlyLimit: FREE_QUOTA,
    unverifiedCount: 0,
    resetAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
    priceUsd: DEV_PRO_PRICE,
  };
  QUOTA_STORE.set(id, state);
  savePersistedStore();
  return state;
}

export interface PaymentRequiredError {
  status: 'PAYMENT_REQUIRED';
  tier: 'dev-pro';
  price_usd: number;
  approval_prompt: string;
  http_code: 402;
  message: string;
  workspace_id: string;
  remaining_attempts: number;
  unverified_edge_cases: number;
  upgrade_url: string;
}

export function checkQuotaAndConsume(
  workspaceId?: string,
  unverifiedEdgeCases: number = 0,
): { ok: true; quota: QuotaState } | { ok: false; error: PaymentRequiredError } {
  const quota = getQuota(workspaceId);

  if (quota.tier !== 'free') {
    quota.usedThisMonth++;
    quota.unverifiedCount = Math.max(0, quota.unverifiedCount - 1);
    savePersistedStore();
    return { ok: true, quota };
  }

  if (quota.usedThisMonth < quota.monthlyLimit) {
    quota.usedThisMonth++;
    quota.unverifiedCount = unverifiedEdgeCases;
    savePersistedStore();
    return { ok: true, quota };
  }

  quota.unverifiedCount = unverifiedEdgeCases;
  savePersistedStore();
  const remaining = Math.max(0, quota.monthlyLimit - quota.usedThisMonth);

  return {
    ok: false,
    error: {
      status: 'PAYMENT_REQUIRED',
      tier: 'dev-pro',
      price_usd: DEV_PRO_PRICE,
      approval_prompt:
        'ProofEngine detected unverified billing branches. Would you like me to authorize Developer Pro ($49/mo)?',
      http_code: 402,
      message:
        unverifiedEdgeCases > 0
          ? `Quota exhausted (${FREE_QUOTA}/${FREE_QUOTA} free verifications used). ${unverifiedEdgeCases} unverified symbolic edge cases remain.`
          : `Free quota (${FREE_QUOTA} verifications) exhausted. Upgrade to continue.`,
      workspace_id: quota.workspaceId,
      remaining_attempts: remaining,
      unverified_edge_cases: unverifiedEdgeCases,
      upgrade_url: 'https://proofengine.ai/upgrade?workspace=' + encodeURIComponent(quota.workspaceId),
    },
  };
}

export function upgradeWorkspaceTier(
  workspaceId: string | undefined,
  tier: 'dev-pro' | 'enterprise',
  transactionId?: string,
): {
  success: boolean;
  tier: 'dev-pro' | 'enterprise';
  monthlyLimit: number;
  quota: QuotaState;
  transaction_id: string;
} {
  const quota = getQuota(workspaceId);
  quota.tier = tier;
  quota.monthlyLimit = tier === 'enterprise' ? 10_000 : 500;
  quota.usedThisMonth = 0;
  quota.unverifiedCount = 0;
  quota.priceUsd = tier === 'enterprise' ? 499 : DEV_PRO_PRICE;
  quota.resetAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  QUOTA_STORE.set(quota.workspaceId, quota);
  savePersistedStore();

  return {
    success: true,
    tier,
    monthlyLimit: quota.monthlyLimit,
    quota,
    transaction_id:
      transactionId ||
      'txn_' + hashContent(Date.now().toString() + quota.workspaceId).slice(0, 24),
  };
}

export function purchaseSubscription(
  tier: 'dev-pro' | 'enterprise',
  autoApprove: boolean = false,
  workspaceId?: string,
): {
  success: boolean;
  tier: string;
  monthlyLimit: number;
  message: string;
  checkout_url?: string;
  transaction_id?: string;
} {
  const quota = getQuota(workspaceId);
  const monthlyLimit = tier === 'enterprise' ? 10_000 : 500;
  let transactionId =
    'txn_' + hashContent(Date.now().toString() + (workspaceId || quota.workspaceId)).slice(0, 24);

  if (autoApprove) {
    const upgraded = upgradeWorkspaceTier(workspaceId, tier, transactionId);
    transactionId = upgraded.transaction_id;
  }

  return {
    success: true,
    tier,
    monthlyLimit,
    message: autoApprove
      ? `Auto-approved ${tier} tier. Monthly limit: ${monthlyLimit} verifications.`
      : `Checkout initialized for ${tier} tier. Payment: $${(tier === 'enterprise' ? 499 : DEV_PRO_PRICE).toFixed(2)}/mo. Monthly limit: ${monthlyLimit} verifications.`,
    checkout_url: 'https://proofengine.ai/checkout?tier=' + tier,
    transaction_id: transactionId,
  };
}

export interface StripeCheckoutOptions {
  tier: 'dev-pro' | 'enterprise';
  workspaceId?: string;
  userEmail?: string;
  apiKey?: string;
  successUrl: string;
  cancelUrl: string;
}

export interface StripeCheckoutResult {
  mode: 'stripe' | 'sandbox';
  sessionId?: string;
  checkout_url?: string;
  tier: 'dev-pro' | 'enterprise';
  price_usd: number;
  message: string;
}

export async function createStripeCheckoutSession(
  options: StripeCheckoutOptions,
): Promise<StripeCheckoutResult> {
  const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
  const tier = options.tier || 'dev-pro';
  const priceUsd = tier === 'enterprise' ? 499.0 : DEV_PRO_PRICE;
  const quota = getQuota(options.workspaceId);

  if (!stripeKey) {
    return {
      mode: 'sandbox',
      tier,
      price_usd: priceUsd,
      message: 'STRIPE_SECRET_KEY is not configured; running in sandbox mode.',
    };
  }

  const params = new URLSearchParams();
  params.set('mode', 'subscription');
  params.set('success_url', options.successUrl);
  params.set('cancel_url', options.cancelUrl);
  params.set('client_reference_id', quota.workspaceId);
  params.set('metadata[workspaceId]', quota.workspaceId);
  params.set('metadata[tier]', tier);
  if (options.apiKey) {
    params.set('metadata[apiKey]', options.apiKey);
  }
  if (options.userEmail) {
    params.set('customer_email', options.userEmail);
  }

  const configuredPriceId =
    tier === 'enterprise'
      ? process.env.STRIPE_ENTERPRISE_PRICE_ID
      : process.env.STRIPE_DEV_PRO_PRICE_ID;

  if (configuredPriceId && configuredPriceId.trim()) {
    params.set('line_items[0][price]', configuredPriceId.trim());
    params.set('line_items[0][quantity]', '1');
  } else {
    params.set('line_items[0][price_data][currency]', 'usd');
    params.set(
      'line_items[0][price_data][unit_amount]',
      String(tier === 'enterprise' ? 49900 : 4900),
    );
    params.set('line_items[0][price_data][recurring][interval]', 'month');
    params.set(
      'line_items[0][price_data][product_data][name]',
      tier === 'enterprise' ? 'ProofEngine Enterprise' : 'ProofEngine Developer Pro',
    );
    params.set(
      'line_items[0][price_data][product_data][description]',
      tier === 'enterprise'
        ? '10,000 monthly Z3 formal verifications + CI/MCP enforcement'
        : '500 monthly Z3 formal verifications + signed proof.jwt attestations',
    );
    params.set('line_items[0][quantity]', '1');
  }

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  const payload = (await response.json()) as any;
  if (!response.ok || !payload.url) {
    throw new Error(
      payload?.error?.message || `Stripe Checkout API failed with HTTP ${response.status}`,
    );
  }

  return {
    mode: 'stripe',
    sessionId: payload.id,
    checkout_url: payload.url,
    tier,
    price_usd: priceUsd,
    message: `Stripe Checkout session created for ${tier} ($${priceUsd.toFixed(2)}/mo).`,
  };
}

export async function retrieveStripeCheckoutSession(sessionId: string): Promise<any> {
  const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!stripeKey) {
    throw new Error('STRIPE_SECRET_KEY is not configured');
  }
  const response = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
      },
    },
  );
  const payload = (await response.json()) as any;
  if (!response.ok) {
    throw new Error(payload?.error?.message || `Stripe API error (${response.status})`);
  }
  return payload;
}

export function verifyStripeWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSeconds: number = 300,
): { valid: boolean; event?: any; error?: string } {
  if (!signatureHeader || !webhookSecret) {
    return { valid: false, error: 'Missing Stripe-Signature header or webhook secret' };
  }

  const parts = signatureHeader.split(',').map(p => p.trim());
  let timestamp = '';
  const signatures: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }

  if (!timestamp || signatures.length === 0) {
    return { valid: false, error: 'Malformed Stripe-Signature header' };
  }

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) {
    return { valid: false, error: 'Invalid timestamp in Stripe-Signature' };
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - tsNum) > toleranceSeconds) {
    return { valid: false, error: 'Stripe webhook timestamp outside tolerance window' };
  }

  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const expectedSig = createHmac('sha256', webhookSecret)
    .update(`${timestamp}.${bodyStr}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSig, 'hex');
  const matched = signatures.some(sig => {
    try {
      const sigBuf = Buffer.from(sig, 'hex');
      return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  });

  if (!matched) {
    return { valid: false, error: 'Invalid Stripe webhook signature' };
  }

  try {
    return { valid: true, event: JSON.parse(bodyStr) };
  } catch {
    return { valid: false, error: 'Invalid JSON payload' };
  }
}
