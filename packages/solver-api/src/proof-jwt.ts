import * as jwt from 'jsonwebtoken';
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  KeyObject,
} from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const DEFAULT_PROOF_SECRET =
  process.env.PROOFENGINE_PROOF_SECRET ||
  'proofengine-dev-secret-change-in-production-32bytes!';

interface Ed25519KeyPair {
  kid: string;
  privateKey: KeyObject;
  publicKey: KeyObject;
  publicJwk: Record<string, unknown>;
}

let cachedKeyPair: Ed25519KeyPair | null = null;

function base64UrlEncode(buf: Buffer | string): string {
  const raw = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'utf8');
  return raw.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function getOrCreateEd25519Keys(): Ed25519KeyPair {
  if (cachedKeyPair) return cachedKeyPair;

  let privPem = (process.env.PROOFENGINE_ED25519_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  let pubPem = (process.env.PROOFENGINE_ED25519_PUBLIC_KEY || '').replace(/\\n/g, '\n').trim();

  const keyFile =
    process.env.PROOFENGINE_ED25519_KEY_FILE ||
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
    } catch {
      // regenerate below
    }
  }

  if (!privPem || !pubPem) {
    const generated = generateKeyPairSync('ed25519', {
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    privPem = generated.privateKey;
    pubPem = generated.publicKey;
    try {
      fs.writeFileSync(
        keyFile,
        JSON.stringify({ privateKeyPem: privPem, publicKeyPem: pubPem }, null, 2),
        'utf8',
      );
    } catch {
      // ignore read-only fs
    }
  }

  const privateKey = createPrivateKey(privPem);
  const publicKey = createPublicKey(pubPem);
  const exportedJwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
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

export function getPublicJWKS(): { keys: Record<string, unknown>[] } {
  const { publicJwk } = getOrCreateEd25519Keys();
  return { keys: [publicJwk] };
}

export interface ProofPayload {
  sub: 'proofengine.verification';
  jti: string;
  iat: number;
  exp: number;
  file_hash: string;
  invariant_hash: string;
  invariant: string;
  variables_count: number;
  constraints_count: number;
  solver: 'z3';
  solver_version: string;
  status: 'PROVEN';
  workspace_id: string;
  tier: 'free' | 'dev-pro' | 'enterprise';
  nonce: string;
}

export function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

export function signProofJWT(payload: Omit<ProofPayload, 'sub' | 'iat' | 'jti' | 'nonce'>): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: ProofPayload = {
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
  const signature = cryptoSign(null, Buffer.from(signingInput, 'utf8'), privateKey);
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function verifyProofJWT(token: string): ProofPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as { alg?: string };

    if (header.alg === 'EdDSA') {
      const { publicKey } = getOrCreateEd25519Keys();
      const signingInput = `${parts[0]}.${parts[1]}`;
      const sig = base64UrlDecode(parts[2]);
      const ok = cryptoVerify(null, Buffer.from(signingInput, 'utf8'), publicKey, sig);
      if (!ok) return null;
      const decoded = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as ProofPayload;
      if (decoded.exp && Math.floor(Date.now() / 1000) > decoded.exp) return null;
      return decoded;
    }

    const decoded = jwt.verify(token, DEFAULT_PROOF_SECRET, { algorithms: ['HS256'] });
    return decoded as ProofPayload;
  } catch {
    return null;
  }
}
