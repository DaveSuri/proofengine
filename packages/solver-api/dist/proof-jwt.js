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
exports.getPublicJWKS = getPublicJWKS;
exports.hashContent = hashContent;
exports.signProofJWT = signProofJWT;
exports.verifyProofJWT = verifyProofJWT;
const jwt = __importStar(require("jsonwebtoken"));
const crypto_1 = require("crypto");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const DEFAULT_PROOF_SECRET = process.env.PROOFENGINE_PROOF_SECRET ||
    'proofengine-dev-secret-change-in-production-32bytes!';
let cachedKeyPair = null;
function base64UrlEncode(buf) {
    const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'utf8');
    return raw.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function base64UrlDecode(str) {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    return Buffer.from(padded, 'base64');
}
function getOrCreateEd25519Keys() {
    if (cachedKeyPair)
        return cachedKeyPair;
    let privPem = (process.env.PROOFENGINE_ED25519_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
    let pubPem = (process.env.PROOFENGINE_ED25519_PUBLIC_KEY || '').replace(/\\n/g, '\n').trim();
    const keyFile = process.env.PROOFENGINE_ED25519_KEY_FILE ||
        path.join(os.tmpdir(), 'proofengine-ed25519-keys.json');
    if (!privPem || !pubPem) {
        try {
            if (fs.existsSync(keyFile)) {
                const saved = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
                if (saved.privateKeyPem && saved.publicKeyPem) {
                    privPem = saved.privateKeyPem;
                    pubPem = saved.publicKeyPem;
                }
            }
        }
        catch {
            // regenerate below
        }
    }
    if (!privPem || !pubPem) {
        const generated = (0, crypto_1.generateKeyPairSync)('ed25519', {
            privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
            publicKeyEncoding: { type: 'spki', format: 'pem' },
        });
        privPem = generated.privateKey;
        pubPem = generated.publicKey;
        try {
            fs.writeFileSync(keyFile, JSON.stringify({ privateKeyPem: privPem, publicKeyPem: pubPem }, null, 2), 'utf8');
        }
        catch {
            // ignore read-only fs
        }
    }
    const privateKey = (0, crypto_1.createPrivateKey)(privPem);
    const publicKey = (0, crypto_1.createPublicKey)(pubPem);
    const exportedJwk = publicKey.export({ format: 'jwk' });
    const kid = 'pe-ed25519-' + hashContent(String(exportedJwk.x || pubPem)).slice(0, 12);
    cachedKeyPair = {
        kid,
        privateKey,
        publicKey,
        publicJwk: {
            ...exportedJwk,
            kid,
            alg: 'EdDSA',
            use: 'sig',
        },
    };
    return cachedKeyPair;
}
function getPublicJWKS() {
    const { publicJwk } = getOrCreateEd25519Keys();
    return { keys: [publicJwk] };
}
function hashContent(content) {
    return (0, crypto_1.createHash)('sha256').update(content).digest('hex');
}
function signProofJWT(payload) {
    const now = Math.floor(Date.now() / 1000);
    const fullPayload = {
        ...payload,
        sub: 'proofengine.verification',
        iat: now,
        jti: 'proof_' + hashContent(payload.invariant + String(now)).slice(0, 24),
        nonce: hashContent(Math.random().toString() + payload.invariant).slice(0, 16),
    };
    const { kid, privateKey } = getOrCreateEd25519Keys();
    const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'EdDSA', typ: 'JWT', kid }));
    const payloadB64 = base64UrlEncode(JSON.stringify(fullPayload));
    const signingInput = `${headerB64}.${payloadB64}`;
    const signature = (0, crypto_1.sign)(null, Buffer.from(signingInput, 'utf8'), privateKey);
    return `${signingInput}.${base64UrlEncode(signature)}`;
}
function verifyProofJWT(token) {
    try {
        const parts = token.split('.');
        if (parts.length !== 3)
            return null;
        const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
        if (header.alg === 'EdDSA') {
            const { publicKey } = getOrCreateEd25519Keys();
            const signingInput = `${parts[0]}.${parts[1]}`;
            const sig = base64UrlDecode(parts[2]);
            const ok = (0, crypto_1.verify)(null, Buffer.from(signingInput, 'utf8'), publicKey, sig);
            if (!ok)
                return null;
            const decoded = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
            if (decoded.exp && Math.floor(Date.now() / 1000) > decoded.exp)
                return null;
            return decoded;
        }
        const decoded = jwt.verify(token, DEFAULT_PROOF_SECRET, { algorithms: ['HS256'] });
        return decoded;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=proof-jwt.js.map