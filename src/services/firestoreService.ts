import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  DEMO_RECEIPT_ID,
  SEED_CHALLENGES,
  SEED_DEMO_RECEIPT,
  SEED_OPPORTUNITIES,
} from '../data/seedData';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  Challenge,
  CommunityOpportunity,
  SkillReceipt,
  Submission,
  UserProfile,
} from '../types/skillcheck';

export interface CatalogResult<T> {
  items: T[];
  source: 'firestore' | 'preview';
}

export async function upsertUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      const updated = {
        displayName: (user.displayName || existing.displayName || 'Student').slice(0, 120),
        email: (user.email || existing.email || '').slice(0, 180),
        photoURL: (user.photoURL || existing.photoURL || '').slice(0, 512),
      };
      await setDoc(ref, updated, { merge: true });
      return { ...existing, ...updated };
    }

    const newProfile = {
      uid: user.uid,
      displayName: (user.displayName || 'Student').slice(0, 120),
      email: (user.email || '').slice(0, 180),
      photoURL: (user.photoURL || '').slice(0, 512),
      role: 'student' as const,
      division: 'college_plus' as const,
      institution: 'Unlisted Campus',
      createdAt: serverTimestamp(),
    };
    await setDoc(ref, newProfile);
    return {
      ...newProfile,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedInitialDataIfEmpty(): Promise<boolean> {
  try {
    const challengeCheck = await getDocs(query(collection(db, 'challenges'), limit(1)));
    let didSeed = false;

    if (challengeCheck.empty) {
      for (const challenge of SEED_CHALLENGES) {
        const { id, ...payload } = challenge;
        await setDoc(doc(db, 'challenges', id), payload);
      }
      didSeed = true;
    }

    const receiptSnap = await getDoc(doc(db, 'receipts', DEMO_RECEIPT_ID));
    if (!receiptSnap.exists()) {
      const { id: _id, ...receiptPayload } = SEED_DEMO_RECEIPT;
      await setDoc(doc(db, 'receipts', DEMO_RECEIPT_ID), receiptPayload);
      didSeed = true;
    }

    const oppCheck = await getDocs(query(collection(db, 'communityOpportunities'), limit(1)));
    if (oppCheck.empty) {
      for (const opp of SEED_OPPORTUNITIES) {
        const { id, ...payload } = opp;
        await setDoc(doc(db, 'communityOpportunities', id), payload);
      }
      didSeed = true;
    }

    return didSeed;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed_initial_data');
  }
}

export async function fetchChallenges(): Promise<CatalogResult<Challenge>> {
  const path = 'challenges';
  try {
    const snap = await getDocs(query(collection(db, path), limit(25)));
    if (snap.empty) {
      return { items: SEED_CHALLENGES, source: 'preview' };
    }
    const items: Challenge[] = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Challenge, 'id'>),
    }));
    return { items, source: 'firestore' };
  } catch (error) {
    console.warn('Falling back to preview challenges:', error);
    return { items: SEED_CHALLENGES, source: 'preview' };
  }
}

export async function fetchOpportunities(): Promise<CatalogResult<CommunityOpportunity>> {
  const path = 'communityOpportunities';
  try {
    const snap = await getDocs(query(collection(db, path), limit(25)));
    if (snap.empty) {
      return { items: SEED_OPPORTUNITIES, source: 'preview' };
    }
    const items: CommunityOpportunity[] = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CommunityOpportunity, 'id'>),
    }));
    return { items, source: 'firestore' };
  } catch (error) {
    console.warn('Falling back to preview opportunities:', error);
    return { items: SEED_OPPORTUNITIES, source: 'preview' };
  }
}

export async function fetchReceiptById(
  receiptId: string
): Promise<{ receipt: SkillReceipt | null; source: 'firestore' | 'preview' | 'not_found' }> {
  const cleanId = receiptId.trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
    return { receipt: null, source: 'not_found' };
  }
  const path = `receipts/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'receipts', cleanId));
    if (snap.exists()) {
      return {
        receipt: { id: snap.id, ...(snap.data() as Omit<SkillReceipt, 'id'>) },
        source: 'firestore',
      };
    }
    if (cleanId === DEMO_RECEIPT_ID) {
      return { receipt: SEED_DEMO_RECEIPT, source: 'preview' };
    }
    return { receipt: null, source: 'not_found' };
  } catch (error) {
    if (cleanId === DEMO_RECEIPT_ID) {
      return { receipt: SEED_DEMO_RECEIPT, source: 'preview' };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createSubmission(
  submission: Omit<Submission, 'id' | 'createdAt'>
): Promise<string> {
  const submissionId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `submissions/${submissionId}`;
  try {
    await setDoc(doc(db, 'submissions', submissionId), {
      ...submission,
      createdAt: serverTimestamp(),
    });
    return submissionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchUserSubmissions(uid: string): Promise<Submission[]> {
  const path = 'submissions';
  try {
    const q = query(collection(db, path), where('uid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Submission, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchDemoReceiptFromServer(): Promise<SkillReceipt | null> {
  try {
    const res = await fetch('/api/tee/demo-receipt');
    if (!res.ok) return null;
    const data = (await res.json()) as { receipt?: SkillReceipt };
    return data.receipt || null;
  } catch {
    return null;
  }
}

export async function createReceipt(receipt: Omit<SkillReceipt, 'id'>): Promise<string> {
  const receiptId = receipt.serialNumber;
  const path = `receipts/${receiptId}`;
  const cleanReceipt = { ...receipt } as Record<string, unknown>;
  delete cleanReceipt.id;
  try {
    await setDoc(doc(db, 'receipts', receiptId), cleanReceipt);
    return receiptId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
