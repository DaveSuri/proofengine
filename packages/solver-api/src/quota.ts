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
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const existing = loadPersistedStore();
    for (const [k, v] of QUOTA_STORE.entries()) {
      existing[k] = v;
    }
    fs.writeFileSync(file, JSON.stringify(existing, null, 2), 'utf-8');
  } catch {
    // ignore write errors
  }
}

export function getAllQuotas(): Record<string, QuotaState> {
  const combined = loadPersistedStore();
  for (const [k, v] of QUOTA_STORE.entries()) {
    combined[k] = v;
  }
  return combined;
}

export function getQuotaFileLocation(): string {
  return getQuotaFilePath();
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

export interface RazorpayOrderOptions {
  tier: 'dev-pro' | 'enterprise';
  workspaceId?: string;
  userEmail?: string;
  userName?: string;
  apiKey?: string;
}

export interface RazorpayOrderResult {
  mode: 'razorpay' | 'sandbox';
  keyId?: string;
  orderId?: string;
  amount?: number;
  currency: 'USD';
  tier: 'dev-pro' | 'enterprise';
  price_usd: number;
  workspaceId: string;
  message: string;
}

export async function createRazorpayOrder(
  options: RazorpayOrderOptions,
): Promise<RazorpayOrderResult> {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const tier = options.tier || 'dev-pro';
  const priceUsd = tier === 'enterprise' ? 499.0 : DEV_PRO_PRICE;
  const amountCents = tier === 'enterprise' ? 49900 : 4900;
  const quota = getQuota(options.workspaceId);

  if (!keyId || !keySecret) {
    return {
      mode: 'sandbox',
      currency: 'USD',
      tier,
      price_usd: priceUsd,
      workspaceId: quota.workspaceId,
      message: 'RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET not configured; running in sandbox mode.',
    };
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const receipt = `pe_${quota.workspaceId}_${Date.now()}`.slice(0, 40);

  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountCents,
      currency: 'USD',
      receipt,
      notes: {
        workspaceId: quota.workspaceId,
        tier,
        apiKey: options.apiKey || '',
        email: options.userEmail || '',
      },
    }),
  });

  const payload = (await response.json()) as any;
  if (!response.ok || !payload.id) {
    throw new Error(
      payload?.error?.description || `Razorpay Order API failed with HTTP ${response.status}`,
    );
  }

  return {
    mode: 'razorpay',
    keyId,
    orderId: payload.id,
    amount: payload.amount,
    currency: 'USD',
    tier,
    price_usd: priceUsd,
    workspaceId: quota.workspaceId,
    message: `Razorpay order created for ${tier} ($${priceUsd.toFixed(2)} USD/mo).`,
  };
}

export function verifyRazorpayPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string = (process.env.RAZORPAY_KEY_SECRET || '').trim(),
): boolean {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  const expected = createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  try {
    const expectedBuf = Buffer.from(expected, 'hex');
    const sigBuf = Buffer.from(signature, 'hex');
    return expectedBuf.length === sigBuf.length && timingSafeEqual(expectedBuf, sigBuf);
  } catch {
    return false;
  }
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string,
): { valid: boolean; event?: any; error?: string } {
  if (!signatureHeader || !webhookSecret) {
    return { valid: false, error: 'Missing X-Razorpay-Signature header or webhook secret' };
  }

  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  const expectedSig = createHmac('sha256', webhookSecret).update(bodyStr).digest('hex');

  try {
    const expectedBuf = Buffer.from(expectedSig, 'hex');
    const sigBuf = Buffer.from(signatureHeader.trim(), 'hex');
    if (expectedBuf.length !== sigBuf.length || !timingSafeEqual(expectedBuf, sigBuf)) {
      return { valid: false, error: 'Invalid Razorpay webhook signature' };
    }
  } catch {
    return { valid: false, error: 'Malformed Razorpay webhook signature' };
  }

  try {
    return { valid: true, event: JSON.parse(bodyStr) };
  } catch {
    return { valid: false, error: 'Invalid JSON payload' };
  }
}
