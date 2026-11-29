import {initializeApp} from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';
import type {ActivityId, HealthProfileId} from '../styles/tokens';
import {displayLocalityName} from './aqi';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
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
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export interface HouseholdMemberInput {
  name: string;
  roleLabel: string;
  healthProfile: HealthProfileId;
  locality: string;
  activity: ActivityId;
  alertThreshold: number;
}

export interface HouseholdMemberDoc extends HouseholdMemberInput {
  id: string;
  ownerId: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

function sanitizeString(value: string, maxLen: number, fallback: string): string {
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function clampThreshold(value: number): number {
  const rounded = Math.round(Number.isFinite(value) ? value : 150);
  return Math.max(50, Math.min(350, rounded));
}

export async function ensureUserAccount(user: User, defaultLocality: string): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const displayName = sanitizeString(
        user.displayName || user.email?.split('@')[0] || 'AirSense Member',
        80,
        'AirSense Member',
      );
      const safeLocality = sanitizeString(displayLocalityName(defaultLocality), 64, 'Gachibowli');
      await setDoc(ref, {
        ownerId: user.uid,
        displayName,
        defaultLocality: safeLocality.length >= 2 ? safeLocality : 'Gachibowli',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToHouseholdMembers(
  userId: string,
  onData: (members: HouseholdMemberDoc[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = `users/${userId}/members`;
  const membersRef = collection(db, 'users', userId, 'members');
  const q = query(membersRef, where('ownerId', '==', userId));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: HouseholdMemberDoc[] = snapshot.docs.map((d) => {
        const data = d.data() as Omit<HouseholdMemberDoc, 'id'>;
        return {
          id: d.id,
          ownerId: data.ownerId,
          name: data.name,
          roleLabel: data.roleLabel,
          healthProfile: data.healthProfile,
          locality: data.locality,
          activity: data.activity,
          alertThreshold: data.alertThreshold,
          createdAt: data.createdAt ?? null,
          updatedAt: data.updatedAt ?? null,
        };
      });
      items.sort((a, b) => {
        const aSec = a.createdAt?.seconds ?? 0;
        const bSec = b.createdAt?.seconds ?? 0;
        if (aSec !== bSec) return aSec - bSec;
        return a.name.localeCompare(b.name);
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function createHouseholdMember(
  user: User,
  input: HouseholdMemberInput,
): Promise<string> {
  await ensureUserAccount(user, input.locality);
  const memberId = `member_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${user.uid}/members/${memberId}`;
  const ref = doc(db, 'users', user.uid, 'members', memberId);

  const safeLocality = sanitizeString(displayLocalityName(input.locality), 64, 'Gachibowli');
  const payload = {
    ownerId: user.uid,
    name: sanitizeString(input.name, 60, 'Household Member'),
    roleLabel: sanitizeString(input.roleLabel, 60, 'Family Member'),
    healthProfile: input.healthProfile,
    locality: safeLocality.length >= 2 ? safeLocality : 'Gachibowli',
    activity: input.activity,
    alertThreshold: clampThreshold(input.alertThreshold),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
    return memberId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateHouseholdMember(
  user: User,
  memberId: string,
  input: HouseholdMemberInput,
): Promise<void> {
  await ensureUserAccount(user, input.locality);
  const path = `users/${user.uid}/members/${memberId}`;
  const ref = doc(db, 'users', user.uid, 'members', memberId);

  const safeLocality = sanitizeString(displayLocalityName(input.locality), 64, 'Gachibowli');
  try {
    await updateDoc(ref, {
      name: sanitizeString(input.name, 60, 'Household Member'),
      roleLabel: sanitizeString(input.roleLabel, 60, 'Family Member'),
      healthProfile: input.healthProfile,
      locality: safeLocality.length >= 2 ? safeLocality : 'Gachibowli',
      activity: input.activity,
      alertThreshold: clampThreshold(input.alertThreshold),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHouseholdMember(user: User, memberId: string): Promise<void> {
  const path = `users/${user.uid}/members/${memberId}`;
  const ref = doc(db, 'users', user.uid, 'members', memberId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
