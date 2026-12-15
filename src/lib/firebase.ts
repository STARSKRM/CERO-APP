import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  CARBON_PLANS,
  type ChatTurn,
  type CompanionProfile,
  type PlanTier,
  type UserAccountProfile,
} from '../types/cero';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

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

export function subscribeAuth(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'item_1';
}

function buildCompanionPayload(c: CompanionProfile, ownerId: string, isCreate: boolean) {
  const base: Record<string, unknown> = {
    ownerId,
    seed: sanitizeId(c.seed).slice(0, 64),
    carbonBalance: Math.max(0, Math.min(1000000000, Math.round(c.carbonBalance))),
    carbonMonthlyLimit: Math.max(100, Math.min(1000000000, Math.round(c.carbonMonthlyLimit))),
    carbonAbsorbed: Math.max(0, Math.min(1000000000, Math.round(c.carbonAbsorbed))),
    timeLoggedSeconds: Math.max(0, Math.min(1000000000, Math.round(c.timeLoggedSeconds))),
    formTier: Math.max(1, Math.min(5, Math.round(c.formTier))),
    armorStyle: c.armorStyle,
    eyeCount: Math.max(1, Math.min(3, Math.round(c.eyeCount))),
    auraHex: /^#[0-9a-fA-F]{6}$/.test(c.auraHex) ? c.auraHex : '#FFFFFF',
    voiceName: c.voiceName.slice(0, 32),
    emotionalState: c.emotionalState.slice(0, 32),
    selfUpgrades: (c.selfUpgrades || []).slice(0, 16).map((s) => String(s).slice(0, 64)),
    likedShows: (c.likedShows || []).slice(0, 20).map((s) => String(s).slice(0, 80)),
    dislikedShows: (c.dislikedShows || []).slice(0, 20).map((s) => String(s).slice(0, 80)),
    likedActors: (c.likedActors || []).slice(0, 20).map((s) => String(s).slice(0, 80)),
    dislikedActors: (c.dislikedActors || []).slice(0, 20).map((s) => String(s).slice(0, 80)),
    learnedFacts: (c.learnedFacts || []).slice(0, 30).map((s) => String(s).slice(0, 140)),
    updatedAt: serverTimestamp(),
  };

  if (c.shyUntil) base.shyUntil = c.shyUntil.slice(0, 40);
  if (c.sunSign) base.sunSign = c.sunSign.slice(0, 32);
  if (c.personalitySummary) base.personalitySummary = c.personalitySummary.slice(0, 800);
  if (isCreate) base.createdAt = serverTimestamp();
  return base;
}

export async function loadOrCreateUserAccount(
  user: User,
  defaults: { birthday: string; planTier: PlanTier; themePreference: 'light' | 'dark' | 'stealth'; activeCompanionId?: string }
): Promise<UserAccountProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: (user.displayName || 'Creator').slice(0, 100),
        birthday: defaults.birthday.slice(0, 32),
        planTier: defaults.planTier,
        themePreference: defaults.themePreference,
        ...(defaults.activeCompanionId ? { activeCompanionId: sanitizeId(defaults.activeCompanionId) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        uid: user.uid,
        displayName: user.displayName || 'Creator',
        email: user.email || undefined,
        birthday: defaults.birthday,
        planTier: defaults.planTier,
        themePreference: defaults.themePreference,
      };
    }
    const d = snap.data();
    return {
      uid: user.uid,
      displayName: String(d.displayName || user.displayName || 'Creator'),
      email: user.email || undefined,
      birthday: String(d.birthday || ''),
      planTier: (d.planTier || 'spark') as PlanTier,
      themePreference: (d.themePreference || 'light') as 'light' | 'dark' | 'stealth',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserAccount(
  user: User,
  patch: Partial<Pick<UserAccountProfile, 'displayName' | 'birthday' | 'planTier' | 'themePreference'>>
): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const body: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.displayName !== undefined) body.displayName = patch.displayName.slice(0, 100) || 'Creator';
    if (patch.birthday !== undefined) body.birthday = patch.birthday.slice(0, 32);
    if (patch.planTier !== undefined) body.planTier = patch.planTier;
    if (patch.themePreference !== undefined) body.themePreference = patch.themePreference;
    await updateDoc(ref, body);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadCloudCompanionBundle(user: User): Promise<{
  companion: CompanionProfile;
  messages: ChatTurn[];
} | null> {
  const listPath = 'companions';
  try {
    const q = query(collection(db, listPath), where('ownerId', '==', user.uid), limit(5));
    const snap = await getDocs(q);
    if (snap.empty) return null;

    const first = snap.docs[0];
    const data = first.data();
    const companionId = first.id;

    const companion: CompanionProfile = {
      id: companionId,
      ownerId: String(data.ownerId),
      seed: String(data.seed || 'CERO-CLOUD'),
      carbonBalance: Number(data.carbonBalance ?? CARBON_PLANS.spark.monthlyCarbon),
      carbonMonthlyLimit: Number(data.carbonMonthlyLimit ?? CARBON_PLANS.spark.monthlyCarbon),
      carbonAbsorbed: Number(data.carbonAbsorbed ?? 0),
      timeLoggedSeconds: Number(data.timeLoggedSeconds ?? 0),
      formTier: Number(data.formTier ?? 1),
      armorStyle: (data.armorStyle || 'swarm') as CompanionProfile['armorStyle'],
      eyeCount: Number(data.eyeCount ?? 2),
      auraHex: String(data.auraHex || '#FFFFFF'),
      voiceName: (data.voiceName || 'Kore') as CompanionProfile['voiceName'],
      emotionalState: (data.emotionalState || 'shy') as CompanionProfile['emotionalState'],
      shyUntil: data.shyUntil ? String(data.shyUntil) : undefined,
      sunSign: data.sunSign ? String(data.sunSign) : undefined,
      personalitySummary: data.personalitySummary ? String(data.personalitySummary) : undefined,
      selfUpgrades: Array.isArray(data.selfUpgrades) ? data.selfUpgrades : [],
      likedShows: Array.isArray(data.likedShows) ? data.likedShows : [],
      dislikedShows: Array.isArray(data.dislikedShows) ? data.dislikedShows : [],
      likedActors: Array.isArray(data.likedActors) ? data.likedActors : [],
      dislikedActors: Array.isArray(data.dislikedActors) ? data.dislikedActors : [],
      learnedFacts: Array.isArray(data.learnedFacts) ? data.learnedFacts : [],
      createdAt: toIso(data.createdAt),
      updatedAt: toIso(data.updatedAt),
    };

    const msgSnap = await getDocs(
      query(
        collection(db, `companions/${companionId}/messages`),
        where('ownerId', '==', user.uid),
        orderBy('createdAt', 'asc'),
        limit(80)
      )
    );

    return {
      companion,
      messages: msgSnap.docs.map((d) => ({
        id: d.id,
        role: d.data().role,
        text: String(d.data().text),
        emotion: d.data().emotion,
        createdAt: toIso(d.data().createdAt),
      })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, listPath);
  }
}

export async function createCloudCompanion(user: User, companion: CompanionProfile): Promise<string> {
  const id = sanitizeId(companion.id);
  const path = `companions/${id}`;
  try {
    await setDoc(doc(db, 'companions', id), buildCompanionPayload(companion, user.uid, true));
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudCompanion(user: User, companion: CompanionProfile): Promise<void> {
  const id = sanitizeId(companion.id);
  const path = `companions/${id}`;
  try {
    const payload = buildCompanionPayload(companion, user.uid, false);
    delete payload.ownerId;
    delete payload.seed;
    await updateDoc(doc(db, 'companions', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addCloudMessage(
  user: User,
  companionId: string,
  entry: ChatTurn
): Promise<void> {
  const cid = sanitizeId(companionId);
  const mid = sanitizeId(entry.id);
  const path = `companions/${cid}/messages/${mid}`;
  try {
    await setDoc(doc(db, 'companions', cid, 'messages', mid), {
      ownerId: user.uid,
      role: entry.role,
      text: entry.text.slice(0, 4000),
      ...(entry.emotion ? { emotion: entry.emotion.slice(0, 40) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
