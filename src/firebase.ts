import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyDpkW2JyTj_-WHiRbxB0_sG5ytjOFd2gxU',
  authDomain: 'ateeg-gam.firebaseapp.com',
  projectId: 'ateeg-gam',
  storageBucket: 'ateeg-gam.firebasestorage.app',
  messagingSenderId: '221027412700',
  appId: '1:221027412700:web:40691ae26253395830e219',
  measurementId: 'G-RK1ZH1X62Q',
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback automatically if strict private browser restricts localStorage
});

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const POPUP_FALLBACK_ERROR_CODES = new Set([
  'auth/popup-blocked',
  'auth/cancelled-popup-request',
  'auth/operation-not-supported-in-this-environment',
]);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  code?: string;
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
  const errObj = error as { code?: unknown; message?: unknown } | null;
  const code = typeof errObj?.code === 'string' && errObj.code ? errObj.code : undefined;
  const message =
    typeof errObj?.message === 'string' && errObj.message
      ? errObj.message
      : error instanceof Error
      ? error.message
      : String(error);

  const errInfo: FirestoreErrorInfo = {
    code,
    error: message,
    operationType,
    path,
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
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirebaseAuthError(error: unknown, contextArabic?: string): string {
  const err = error as { code?: unknown; message?: unknown } | null;
  const code = typeof err?.code === 'string' && err.code ? err.code : 'auth/unknown-error';
  const message =
    typeof err?.message === 'string' && err.message
      ? err.message
      : error instanceof Error
      ? error.message
      : String(error);
  const technical = `${code}: ${message}`;
  return contextArabic ? `${contextArabic} (${technical})` : `خطأ المصادقة (${technical})`;
}

/**
 * Extracts the exact Firebase error.code and error.message from either a raw FirebaseError
 * or a JSON-wrapped handleFirestoreError error so real diagnostics are shown directly on screen.
 */
export function formatFirestoreErrorForUser(error: unknown, contextArabic?: string): string {
  let code = '';
  let message = '';
  let path = '';

  const errObj = error as { code?: unknown; message?: unknown } | null;
  if (typeof errObj?.code === 'string' && errObj.code) {
    code = errObj.code;
  }
  const rawMessage =
    typeof errObj?.message === 'string' && errObj.message
      ? errObj.message
      : error instanceof Error
      ? error.message
      : String(error);

  try {
    const parsed = JSON.parse(rawMessage) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      code = parsed.code || code || 'firestore/error';
      message = parsed.error;
      if (parsed.path) path = ` [${parsed.path}]`;
    } else {
      message = rawMessage;
    }
  } catch {
    message = rawMessage;
  }

  const finalCode = code || 'firestore/unknown-error';
  const technical = `${finalCode}${path}: ${message}`;
  return contextArabic ? `${contextArabic} — ${technical}` : technical;
}

/**
 * Captures any returning Google signInWithRedirect session on initial app load
 * BEFORE attaching onAuthStateChanged so the login screen never flashes mistakenly.
 */
export async function resolveGoogleRedirectAuth(): Promise<{
  user: User | null;
  errorMessage: string | null;
}> {
  try {
    const result = await getRedirectResult(auth);
    if (result?.user) {
      return { user: result.user, errorMessage: null };
    }
    return { user: auth.currentUser, errorMessage: null };
  } catch (err) {
    return {
      user: null,
      errorMessage: formatFirebaseAuthError(err, 'تعذر إكمال العودة من مصادقة Google'),
    };
  }
}

/**
 * Google Sign-In:
 * 1. Uses fast signInWithPopup first in standard browsers.
 * 2. Automatically switches to signInWithRedirect in the same click if popup is blocked
 *    or unsupported (auth/popup-blocked, auth/cancelled-popup-request,
 *    auth/operation-not-supported-in-this-environment).
 */
export async function signInWithGoogle(): Promise<User | null> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  } catch (popupErr) {
    const code =
      typeof (popupErr as { code?: unknown })?.code === 'string'
        ? (popupErr as { code: string }).code
        : '';

    if (POPUP_FALLBACK_ERROR_CODES.has(code)) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }

    throw popupErr;
  }
}

/**
 * Quick Guest Sign-In (Anonymous Authentication) without requiring a Google account.
 */
export async function signInAsGuest(): Promise<User> {
  const cred = await signInAnonymously(auth);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

/**
 * Converts any human-friendly room code (Arabic or English) into a deterministic
 * Firestore-safe document ID matching ^[a-zA-Z0-9_\-]+$ (2..40 chars).
 */
export function sanitizeRoomId(rawCode: string): string {
  const trimmed = rawCode.trim();
  const asciiClean = trimmed
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '');

  if (asciiClean.length >= 2) {
    return asciiClean.slice(0, 36);
  }

  // Deterministic safe hex hash for Arabic/non-ASCII secret room codes
  let hash = 2166136261;
  for (let i = 0; i < trimmed.length; i++) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `room_${hex}`;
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
testConnection();
