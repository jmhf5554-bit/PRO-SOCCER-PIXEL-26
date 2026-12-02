import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface VerifiedUser {
  uid: string;
  email?: string;
  name?: string;
}

export interface AuthRequest extends Request {
  user?: VerifiedUser;
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const fallbackSecret = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : fallbackSecret;
}

export function signDeviceToken(uid: string, name: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid,
      name,
      exp: Date.now() + TOKEN_TTL_MS
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
  return `dev.${payload}.${sig}`;
}

export function verifyDeviceToken(token: string): VerifiedUser | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'dev') return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: unknown;
      name?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.uid !== 'string' ||
      !parsed.uid.startsWith('dev_') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      email: '',
      name: typeof parsed.name === 'string' ? parsed.name : ''
    };
  } catch {
    return null;
  }
}

export async function verifyBearerToken(token: string): Promise<VerifiedUser> {
  if (token.startsWith('dev.')) {
    const deviceUser = verifyDeviceToken(token);
    if (!deviceUser) {
      throw new Error('Token de dispositivo inválido ou expirado.');
    }
    return deviceUser;
  }

  const decoded = await adminAuth.verifyIdToken(token);
  return {
    uid: decoded.uid,
    email: decoded.email || '',
    name: typeof decoded.name === 'string' ? decoded.name : ''
  };
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada. Entre no modo online para continuar.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação ausente.' });
    return;
  }

  try {
    req.user = await verifyBearerToken(token);
    next();
  } catch (error) {
    console.error('Error verifying auth token:', error);
    res.status(401).json({ error: 'Sessão expirada ou inválida. Entre novamente no modo online.' });
  }
};
