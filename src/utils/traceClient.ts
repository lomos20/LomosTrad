import { doc, setDoc } from 'firebase/firestore';
import {
  ActivityTraceCategory,
  ActivityTraceRecord,
  ActivityTraceSeverity,
} from '../../shared/types';
import { auth, db, ensureVerifiedUserProfile, OperationType, handleFirestoreError } from '../services/firebase';

let lastNavTraceKey = '';
let lastNavTraceMs = 0;

export async function recordClientTrace(input: {
  category: ActivityTraceCategory;
  action: string;
  details: string;
  symbol?: string;
  severity?: ActivityTraceSeverity;
  metadata?: Record<string, unknown>;
}): Promise<ActivityTraceRecord | null> {
  const nowMs = Date.now();
  if (input.category === 'NAVIGATION') {
    const key = `${input.action}:${input.symbol || ''}`;
    if (key === lastNavTraceKey && nowMs - lastNavTraceMs < 1500) {
      return null;
    }
    lastNavTraceKey = key;
    lastNavTraceMs = nowMs;
  }

  const user = auth.currentUser;
  const uid = (user?.uid || 'visitor').slice(0, 128);
  const actorName = (user?.displayName || user?.email || 'Visiteur Public').slice(0, 128);
  const traceId = `tr_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

  let idToken = '';
  if (user) {
    try {
      idToken = await user.getIdToken();
    } catch {
      idToken = '';
    }
  }

  let savedTrace: ActivityTraceRecord | null = null;

  const safeAction = input.action.trim().slice(0, 128) || 'Action';
  const safeDetails = input.details.trim().slice(0, 1024) || safeAction;
  const safeSymbol = input.symbol?.trim().slice(0, 32);

  try {
    const res = await fetch('/api/traces', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        id: traceId,
        uid,
        actorName,
        category: input.category,
        action: safeAction,
        details: safeDetails,
        ...(safeSymbol ? { symbol: safeSymbol } : {}),
        severity: input.severity || 'INFO',
        metadata: input.metadata,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { trace?: ActivityTraceRecord };
      savedTrace = data.trace || null;
    }
  } catch {
    // non-blocking network fallback
  }

  // Mirror every verified user movement/action into Firestore immutable audit subcollection
  if (user && user.emailVerified) {
    const logPath = `users/${user.uid}/activity_logs/${traceId}`;
    try {
      const profileReady = await ensureVerifiedUserProfile(user);
      if (profileReady) {
        await setDoc(doc(db, 'users', user.uid, 'activity_logs', traceId), {
          traceId,
          uid: user.uid.slice(0, 128),
          category: input.category,
          action: safeAction,
          details: safeDetails,
          ...(safeSymbol ? { symbol: safeSymbol } : {}),
          severity: input.severity || 'INFO',
          createdAt: nowMs,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        try {
          handleFirestoreError(err, OperationType.CREATE, logPath);
        } catch {
          // already logged structurally to console
        }
      }
    }
  }

  return savedTrace;
}
