"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEV_PRO_PRICE = exports.FREE_QUOTA = void 0;
exports.getWorkspaceId = getWorkspaceId;
exports.getQuota = getQuota;
exports.resetQuota = resetQuota;
exports.checkQuotaAndConsume = checkQuotaAndConsume;
exports.upgradeWorkspaceTier = upgradeWorkspaceTier;
exports.purchaseSubscription = purchaseSubscription;
exports.createRazorpayOrder = createRazorpayOrder;
exports.verifyRazorpayPaymentSignature = verifyRazorpayPaymentSignature;
exports.verifyRazorpayWebhookSignature = verifyRazorpayWebhookSignature;
const crypto_1 = require("crypto");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
function hashContent(content) {
    return (0, crypto_1.createHash)('sha256').update(content).digest('hex');
}
const QUOTA_STORE = new Map();
exports.FREE_QUOTA = 10;
exports.DEV_PRO_PRICE = 49.0;
function getQuotaFilePath() {
    return (process.env.PROOFENGINE_QUOTA_FILE ||
        path.join(os.tmpdir(), 'proofengine-workspace-quotas.json'));
}
function loadPersistedStore() {
    try {
        const file = getQuotaFilePath();
        if (fs.existsSync(file)) {
            const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
            if (data && typeof data === 'object') {
                return data;
            }
        }
    }
    catch {
        // ignore read errors
    }
    return {};
}
function savePersistedStore() {
    try {
        const file = getQuotaFilePath();
        const existing = loadPersistedStore();
        for (const [k, v] of QUOTA_STORE.entries()) {
            existing[k] = v;
        }
        fs.writeFileSync(file, JSON.stringify(existing, null, 2), 'utf-8');
    }
    catch {
        // ignore write errors
    }
}
function getWorkspaceId() {
    return (process.env.PROOFENGINE_WORKSPACE_ID ||
        'workspace_' + os.hostname() + '_' + process.cwd().replace(/[^a-zA-Z0-9]/g, '_'));
}
function getQuota(workspaceId) {
    const id = workspaceId || getWorkspaceId();
    const persisted = loadPersistedStore();
    if (persisted[id]) {
        QUOTA_STORE.set(id, persisted[id]);
        return persisted[id];
    }
    if (!QUOTA_STORE.has(id)) {
        const initial = {
            workspaceId: id,
            tier: 'free',
            usedThisMonth: 0,
            monthlyLimit: exports.FREE_QUOTA,
            unverifiedCount: 0,
            resetAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
            priceUsd: exports.DEV_PRO_PRICE,
        };
        QUOTA_STORE.set(id, initial);
        savePersistedStore();
    }
    return QUOTA_STORE.get(id);
}
function resetQuota(workspaceId) {
    const id = workspaceId || getWorkspaceId();
    const state = {
        workspaceId: id,
        tier: 'free',
        usedThisMonth: 0,
        monthlyLimit: exports.FREE_QUOTA,
        unverifiedCount: 0,
        resetAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
        priceUsd: exports.DEV_PRO_PRICE,
    };
    QUOTA_STORE.set(id, state);
    savePersistedStore();
    return state;
}
function checkQuotaAndConsume(workspaceId, unverifiedEdgeCases = 0) {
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
            price_usd: exports.DEV_PRO_PRICE,
            approval_prompt: 'ProofEngine detected unverified billing branches. Would you like me to authorize Developer Pro ($49/mo)?',
            http_code: 402,
            message: unverifiedEdgeCases > 0
                ? `Quota exhausted (${exports.FREE_QUOTA}/${exports.FREE_QUOTA} free verifications used). ${unverifiedEdgeCases} unverified symbolic edge cases remain.`
                : `Free quota (${exports.FREE_QUOTA} verifications) exhausted. Upgrade to continue.`,
            workspace_id: quota.workspaceId,
            remaining_attempts: remaining,
            unverified_edge_cases: unverifiedEdgeCases,
            upgrade_url: 'https://proofengine.ai/upgrade?workspace=' + encodeURIComponent(quota.workspaceId),
        },
    };
}
function upgradeWorkspaceTier(workspaceId, tier, transactionId) {
    const quota = getQuota(workspaceId);
    quota.tier = tier;
    quota.monthlyLimit = tier === 'enterprise' ? 10000 : 500;
    quota.usedThisMonth = 0;
    quota.unverifiedCount = 0;
    quota.priceUsd = tier === 'enterprise' ? 499 : exports.DEV_PRO_PRICE;
    quota.resetAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
    QUOTA_STORE.set(quota.workspaceId, quota);
    savePersistedStore();
    return {
        success: true,
        tier,
        monthlyLimit: quota.monthlyLimit,
        quota,
        transaction_id: transactionId ||
            'txn_' + hashContent(Date.now().toString() + quota.workspaceId).slice(0, 24),
    };
}
function purchaseSubscription(tier, autoApprove = false, workspaceId) {
    const quota = getQuota(workspaceId);
    const monthlyLimit = tier === 'enterprise' ? 10000 : 500;
    let transactionId = 'txn_' + hashContent(Date.now().toString() + (workspaceId || quota.workspaceId)).slice(0, 24);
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
            : `Checkout initialized for ${tier} tier. Payment: $${(tier === 'enterprise' ? 499 : exports.DEV_PRO_PRICE).toFixed(2)}/mo. Monthly limit: ${monthlyLimit} verifications.`,
        checkout_url: 'https://proofengine.ai/checkout?tier=' + tier,
        transaction_id: transactionId,
    };
}
async function createRazorpayOrder(options) {
    const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    const tier = options.tier || 'dev-pro';
    const priceUsd = tier === 'enterprise' ? 499.0 : exports.DEV_PRO_PRICE;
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
    const payload = (await response.json());
    if (!response.ok || !payload.id) {
        throw new Error(payload?.error?.description || `Razorpay Order API failed with HTTP ${response.status}`);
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
function verifyRazorpayPaymentSignature(orderId, paymentId, signature, keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim()) {
    if (!orderId || !paymentId || !signature || !keySecret)
        return false;
    const expected = (0, crypto_1.createHmac)('sha256', keySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
    try {
        const expectedBuf = Buffer.from(expected, 'hex');
        const sigBuf = Buffer.from(signature, 'hex');
        return expectedBuf.length === sigBuf.length && (0, crypto_1.timingSafeEqual)(expectedBuf, sigBuf);
    }
    catch {
        return false;
    }
}
function verifyRazorpayWebhookSignature(rawBody, signatureHeader, webhookSecret) {
    if (!signatureHeader || !webhookSecret) {
        return { valid: false, error: 'Missing X-Razorpay-Signature header or webhook secret' };
    }
    const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const expectedSig = (0, crypto_1.createHmac)('sha256', webhookSecret).update(bodyStr).digest('hex');
    try {
        const expectedBuf = Buffer.from(expectedSig, 'hex');
        const sigBuf = Buffer.from(signatureHeader.trim(), 'hex');
        if (expectedBuf.length !== sigBuf.length || !(0, crypto_1.timingSafeEqual)(expectedBuf, sigBuf)) {
            return { valid: false, error: 'Invalid Razorpay webhook signature' };
        }
    }
    catch {
        return { valid: false, error: 'Malformed Razorpay webhook signature' };
    }
    try {
        return { valid: true, event: JSON.parse(bodyStr) };
    }
    catch {
        return { valid: false, error: 'Invalid JSON payload' };
    }
}
//# sourceMappingURL=quota.js.map