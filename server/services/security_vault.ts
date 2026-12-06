import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {db} from '../db/database.ts';
import {traceLogger} from './trace_logger.ts';
import type {UserSecurityStatus} from '../../shared/types.ts';

interface SecurityRow {
  uid: string;
  anti_phishing_hint: string;
  pin_salt: string;
  pin_hash: string;
  pin_enabled: number;
  failed_attempts: number;
  locked_until_ms: number | null;
  last_auth_at: number | null;
  updated_at: number;
}

function getFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as {projectId?: string};
    return parsed.projectId || 'robust-net-1q7xb';
  } catch {
    return 'robust-net-1q7xb';
  }
}

const FIREBASE_PROJECT_ID = getFirebaseProjectId();
let cachedCerts: {certs: Record<string, string>; expiresAtMs: number} = {certs: {}, expiresAtMs: 0};

async function fetchGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < cachedCerts.expiresAtMs && Object.keys(cachedCerts.certs).length > 0) {
    return cachedCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Impossible de récupérer les certificats Firebase.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await res.json()) as Record<string, string>;
  cachedCerts = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

function decodeBase64Url(str: string): Buffer {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export async function verifyFirebaseBearerToken(authHeader?: string): Promise<VerifiedFirebaseToken | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const headerJson = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as {alg?: string; kid?: string};
    const payloadJson = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (headerJson.alg !== 'RS256' || !headerJson.kid) return null;
    if (payloadJson.aud !== FIREBASE_PROJECT_ID) return null;
    if (payloadJson.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payloadJson.sub || typeof payloadJson.sub !== 'string' || payloadJson.sub.length > 128) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payloadJson.exp || payloadJson.exp <= nowSec) return null;

    const certs = await fetchGoogleCerts();
    const pem = certs[headerJson.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sig = decodeBase64Url(parts[2]);
    if (!verifier.verify(pem, sig)) return null;

    return {
      uid: payloadJson.sub,
      email: payloadJson.email,
      emailVerified: Boolean(payloadJson.email_verified),
    };
  } catch {
    return null;
  }
}

function hashPin(pin: string, salt: string): Buffer {
  return crypto.scryptSync(pin, salt, 32);
}

function computeSecurityScore(row: SecurityRow | undefined, emailVerified: boolean): number {
  let score = 35; // base authenticated account
  if (emailVerified) score += 25;
  if (row?.pin_enabled) score += 25;
  if (row?.anti_phishing_hint && row.anti_phishing_hint.trim().length >= 3) score += 15;
  return Math.min(100, score);
}

class SecurityVaultService {
  public getStatus(uid: string, emailVerified = false): UserSecurityStatus {
    const row = db.prepare('SELECT * FROM user_security WHERE uid = ?').get(uid) as SecurityRow | undefined;
    const nowMs = Date.now();
    const isLocked = Boolean(row?.locked_until_ms && row.locked_until_ms > nowMs);
    return {
      uid,
      pinEnabled: Boolean(row?.pin_enabled),
      antiPhishingHint: row?.anti_phishing_hint || '',
      securityScore: computeSecurityScore(row, emailVerified),
      failedAttempts: row?.failed_attempts || 0,
      isLocked,
      lockedUntilMs: isLocked ? row?.locked_until_ms || null : null,
      lastAuthAt: row?.last_auth_at || null,
      updatedAt: row?.updated_at || null,
    };
  }

  public recordAuthEvent(uid: string, actorName: string, emailVerified: boolean) {
    const nowMs = Date.now();
    const existing = db.prepare('SELECT uid FROM user_security WHERE uid = ?').get(uid) as {uid: string} | undefined;
    if (existing) {
      db.prepare('UPDATE user_security SET last_auth_at = ?, updated_at = ? WHERE uid = ?').run(nowMs, nowMs, uid);
    } else {
      db.prepare(
        `INSERT INTO user_security (
          uid, anti_phishing_hint, pin_salt, pin_hash, pin_enabled, failed_attempts, locked_until_ms, last_auth_at, updated_at
        ) VALUES (?, '', '', '', 0, 0, NULL, ?, ?)`
      ).run(uid, nowMs, nowMs);
    }

    traceLogger.record({
      uid,
      actorName,
      category: 'AUTH_SECURITY',
      action: 'SESSION_AUTHENTICATED',
      details: `Connexion sécurisée vérifiée (Email vérifié : ${emailVerified ? 'OUI' : 'EN ATTENTE'}).`,
      severity: 'SECURITY',
      createdAt: nowMs,
    });
  }

  public configureVault(opts: {
    uid: string;
    actorName: string;
    emailVerified: boolean;
    pin?: string;
    antiPhishingHint?: string;
  }): {ok: true; status: UserSecurityStatus} | {ok: false; error: string} {
    const cleanHint = (opts.antiPhishingHint ?? '').trim().slice(0, 64);
    const nowMs = Date.now();
    const existing = db.prepare('SELECT * FROM user_security WHERE uid = ?').get(opts.uid) as SecurityRow | undefined;

    let pinSalt = existing?.pin_salt || '';
    let pinHashHex = existing?.pin_hash || '';
    let pinEnabled = existing?.pin_enabled || 0;

    if (opts.pin !== undefined && opts.pin.length > 0) {
      if (!/^\d{6}$/.test(opts.pin)) {
        return {ok: false, error: 'Le code PIN anti-arnaque doit contenir exactement 6 chiffres.'};
      }
      pinSalt = crypto.randomBytes(16).toString('hex');
      pinHashHex = hashPin(opts.pin, pinSalt).toString('hex');
      pinEnabled = 1;
    }

    if (existing) {
      db.prepare(
        `UPDATE user_security
         SET anti_phishing_hint = ?, pin_salt = ?, pin_hash = ?, pin_enabled = ?, failed_attempts = 0, locked_until_ms = NULL, updated_at = ?
         WHERE uid = ?`
      ).run(cleanHint || existing.anti_phishing_hint, pinSalt, pinHashHex, pinEnabled, nowMs, opts.uid);
    } else {
      db.prepare(
        `INSERT INTO user_security (
          uid, anti_phishing_hint, pin_salt, pin_hash, pin_enabled, failed_attempts, locked_until_ms, last_auth_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`
      ).run(opts.uid, cleanHint, pinSalt, pinHashHex, pinEnabled, nowMs, nowMs);
    }

    traceLogger.record({
      uid: opts.uid,
      actorName: opts.actorName,
      category: 'AUTH_SECURITY',
      action: 'SECURITY_VAULT_UPDATED',
      details: `Bouclier anti-arnaque mis à jour (${pinEnabled ? 'PIN 6 chiffres chiffré activé' : 'Phrase anti-phishing mise à jour'}).`,
      severity: 'SECURITY',
      createdAt: nowMs,
    });

    return {ok: true, status: this.getStatus(opts.uid, opts.emailVerified)};
  }

  public verifyPin(opts: {
    uid: string;
    actorName: string;
    pin: string;
    emailVerified: boolean;
  }): {ok: boolean; error?: string; status: UserSecurityStatus} {
    const row = db.prepare('SELECT * FROM user_security WHERE uid = ?').get(opts.uid) as SecurityRow | undefined;
    const nowMs = Date.now();
    if (!row || !row.pin_enabled || !row.pin_salt || !row.pin_hash) {
      return {ok: false, error: 'Aucun code PIN configuré sur ce compte.', status: this.getStatus(opts.uid, opts.emailVerified)};
    }
    if (row.locked_until_ms && row.locked_until_ms > nowMs) {
      const remSec = Math.ceil((row.locked_until_ms - nowMs) / 1000);
      return {
        ok: false,
        error: `Compte temporairement verrouillé contre le brute-force (${remSec}s restantes).`,
        status: this.getStatus(opts.uid, opts.emailVerified),
      };
    }

    if (!/^\d{6}$/.test(opts.pin)) {
      return {ok: false, error: 'Format PIN invalide (6 chiffres attendus).', status: this.getStatus(opts.uid, opts.emailVerified)};
    }

    const expected = Buffer.from(row.pin_hash, 'hex');
    const actual = hashPin(opts.pin, row.pin_salt);
    const match = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

    if (match) {
      db.prepare('UPDATE user_security SET failed_attempts = 0, locked_until_ms = NULL, updated_at = ? WHERE uid = ?').run(
        nowMs,
        opts.uid
      );
      traceLogger.record({
        uid: opts.uid,
        actorName: opts.actorName,
        category: 'AUTH_SECURITY',
        action: 'PIN_VERIFIED',
        details: 'Code PIN de sécurité vérifié avec succès.',
        severity: 'SUCCESS',
        createdAt: nowMs,
      });
      return {ok: true, status: this.getStatus(opts.uid, opts.emailVerified)};
    }

    const attempts = (row.failed_attempts || 0) + 1;
    const lockedUntil = attempts >= 5 ? nowMs + 5 * 60_000 : null;
    db.prepare('UPDATE user_security SET failed_attempts = ?, locked_until_ms = ?, updated_at = ? WHERE uid = ?').run(
      attempts,
      lockedUntil,
      nowMs,
      opts.uid
    );
    traceLogger.record({
      uid: opts.uid,
      actorName: opts.actorName,
      category: 'AUTH_SECURITY',
      action: 'PIN_FAILED_ATTEMPT',
      details: lockedUntil
        ? `Tentative PIN échouée (${attempts}/5) — verrouillage anti-intrusion 5 minutes déclenché.`
        : `Tentative PIN échouée (${attempts}/5).`,
      severity: 'WARNING',
      createdAt: nowMs,
    });
    return {
      ok: false,
      error: lockedUntil
        ? 'Trop de tentatives échouées : verrouillage de sécurité activé pendant 5 minutes.'
        : `Code PIN incorrect (${attempts}/5 tentatives avant verrouillage).`,
      status: this.getStatus(opts.uid, opts.emailVerified),
    };
  }
}

export const securityVault = new SecurityVaultService();
