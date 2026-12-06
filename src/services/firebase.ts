import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updatePassword,
  updateProfile,
  reauthenticateWithCredential,
  EmailAuthProvider,
  User,
} from 'firebase/auth';
import {
  doc,
  Firestore,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

let dbInstance: Firestore;
try {
  // Force HTTP long-polling to avoid 10s WebChannel streaming hangs in proxied/iframe environments
  dbInstance = initializeFirestore(
    app,
    { experimentalForceLongPolling: true },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = dbInstance;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function ensureVerifiedUserProfile(
  user: User,
  extras?: {
    antiPhishingHint?: string;
    pinEnabled?: boolean;
    securityScore?: number;
    onboardingCompleted?: boolean;
    currentWinStreak?: number;
    bestWinStreak?: number;
    totalWins?: number;
    totalLosses?: number;
  }
): Promise<boolean> {
  if (!user.emailVerified) return false;
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const nowMs = Date.now();
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid.slice(0, 128),
        email: (user.email || '').slice(0, 256),
        displayName: (user.displayName || user.email || 'Trader').slice(0, 128),
        photoURL: (user.photoURL || '').slice(0, 512),
        antiPhishingHint: (extras?.antiPhishingHint || '').slice(0, 64),
        pinEnabled: Boolean(extras?.pinEnabled),
        securityScore: typeof extras?.securityScore === 'number' ? extras.securityScore : 60,
        currentWinStreak: extras?.currentWinStreak ?? 0,
        bestWinStreak: extras?.bestWinStreak ?? 0,
        totalWins: extras?.totalWins ?? 0,
        totalLosses: extras?.totalLosses ?? 0,
        onboardingCompleted: Boolean(extras?.onboardingCompleted),
        lastSecurityUpdateAt: nowMs,
        createdAt: nowMs,
      });
    } else if (extras) {
      const existing = snap.data();
      await setDoc(
        ref,
        {
          uid: existing.uid,
          createdAt: existing.createdAt,
          email: (user.email || existing.email || '').slice(0, 256),
          displayName: (user.displayName || existing.displayName || 'Trader').slice(0, 128),
          photoURL: (user.photoURL || existing.photoURL || '').slice(0, 512),
          ...(extras.antiPhishingHint !== undefined
            ? { antiPhishingHint: extras.antiPhishingHint.slice(0, 64) }
            : {}),
          ...(extras.pinEnabled !== undefined ? { pinEnabled: extras.pinEnabled } : {}),
          ...(extras.securityScore !== undefined ? { securityScore: extras.securityScore } : {}),
          ...(extras.onboardingCompleted !== undefined ? { onboardingCompleted: extras.onboardingCompleted } : {}),
          ...(extras.currentWinStreak !== undefined ? { currentWinStreak: extras.currentWinStreak } : {}),
          ...(extras.bestWinStreak !== undefined ? { bestWinStreak: extras.bestWinStreak } : {}),
          ...(extras.totalWins !== undefined ? { totalWins: extras.totalWins } : {}),
          ...(extras.totalLosses !== undefined ? { totalLosses: extras.totalLosses } : {}),
          lastSecurityUpdateAt: nowMs,
        },
        { merge: true }
      );
    }
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }
    return false;
  }
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && navigator.onLine !== false) {
  void testConnection();
}

export {
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updatePassword,
  updateProfile,
  reauthenticateWithCredential,
  EmailAuthProvider,
};
export type { User };
