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
  updateDoc,
  where,
} from 'firebase/firestore';
import { FLAGSHIP_CURRICULA, FLAGSHIP_OPPORTUNITIES } from '../data/flagshipCurricula';
import {
  db,
  handleFirestoreError,
  isOfflineFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  ApplicationRecord,
  ApplicationStatus,
  Challenge,
  CommunityOpportunity,
  Curriculum,
  SkillDomain,
  SkillReceipt,
  Submission,
  UserProfile,
} from '../types/skillcheck';

function buildFallbackProfile(user: User): UserProfile {
  return {
    uid: user.uid,
    displayName: (user.displayName || 'Student').slice(0, 120),
    email: (user.email || '').slice(0, 180),
    photoURL: (user.photoURL || '').slice(0, 512),
    role: 'student',
    division: 'college_plus',
    institution: 'Unlisted Campus',
    createdAt: new Date().toISOString(),
  };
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
      if (
        updated.displayName === existing.displayName &&
        updated.email === existing.email &&
        updated.photoURL === existing.photoURL
      ) {
        return existing;
      }
      await updateDoc(ref, updated);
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
    if (isOfflineFirestoreError(error)) {
      console.warn('Firestore offline during profile sync; using session profile temporarily.');
      return buildFallbackProfile(user);
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserDomain(uid: string, selectedDomain: SkillDomain): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), { selectedDomain });
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function checkIsReviewerInFirestore(uid: string): Promise<boolean> {
  if (!uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return false;
  try {
    const snap = await getDoc(doc(db, 'reviewers', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

function receiptStorageKey(uid: string): string {
  return `skillcheck:receiptIds:${uid}`;
}

export function rememberUserReceiptId(uid: string, receiptId: string): void {
  if (typeof window === 'undefined' || !uid || !receiptId) return;
  try {
    const key = receiptStorageKey(uid);
    const raw = window.localStorage.getItem(key);
    const list: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    const next = [receiptId, ...list.filter((item) => item !== receiptId)].slice(0, 50);
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}

function readRememberedReceiptIds(uid: string): string[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(receiptStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is string => typeof item === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(item)
    );
  } catch {
    return [];
  }
}

export async function fetchCurricula(): Promise<Curriculum[]> {
  const path = 'curricula';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Curriculum, 'id'>),
    }));
  } catch (error) {
    if (isOfflineFirestoreError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCurriculum(
  uid: string,
  curriculum: Omit<Curriculum, 'createdByUid'>
): Promise<string> {
  const id = curriculum.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 100);
  const path = `curricula/${id}`;
  const payload: Record<string, unknown> = {
    slug: curriculum.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 80) || id,
    title: curriculum.title.trim().slice(0, 160),
    roleTitle: curriculum.roleTitle.trim().slice(0, 120),
    domain: curriculum.domain,
    checkType: curriculum.checkType,
    difficulty: curriculum.difficulty,
    estimatedMinutes: Math.max(1, Math.min(60, Math.round(curriculum.estimatedMinutes))),
    industrySkills: curriculum.industrySkills.slice(0, 12),
    roadmap: curriculum.roadmap.slice(0, 3),
    taskBrief: curriculum.taskBrief.trim().slice(0, 4000),
    rubric: curriculum.rubric.slice(0, 8),
    isAiGenerated: Boolean(curriculum.isAiGenerated),
    createdByUid: uid,
    createdAt: curriculum.createdAt || new Date().toISOString(),
  };
  if (curriculum.starterCode) payload.starterCode = curriculum.starterCode.slice(0, 12000);
  if (curriculum.testCases?.length) payload.testCases = curriculum.testCases.slice(0, 10);
  if (curriculum.caseTemplate) payload.caseTemplate = curriculum.caseTemplate.slice(0, 4000);

  try {
    await setDoc(doc(db, 'curricula', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchChallenges(): Promise<Challenge[]> {
  const path = 'challenges';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<Challenge, 'id'>),
    }));
  } catch (error) {
    if (isOfflineFirestoreError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createChallenge(
  uid: string,
  input: Omit<Challenge, 'id' | 'createdByUid'>
): Promise<string> {
  const slugBase = input.slug
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const id = `challenge-${slugBase || 'custom'}-${Date.now().toString(36).slice(-4)}`;
  const path = `challenges/${id}`;
  try {
    await setDoc(doc(db, 'challenges', id), {
      slug: (slugBase || id).slice(0, 80),
      title: input.title.trim().slice(0, 140),
      domain: input.domain.trim().slice(0, 80),
      difficulty: input.difficulty,
      estimatedMinutes: Math.max(1, Math.min(60, Math.round(input.estimatedMinutes))),
      brokenDescription: input.brokenDescription.trim().slice(0, 1500),
      starterCode: input.starterCode.slice(0, 12000),
      testCases: input.testCases.slice(0, 10),
      createdByUid: uid,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchOpportunities(): Promise<CommunityOpportunity[]> {
  const path = 'communityOpportunities';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CommunityOpportunity, 'id'>),
    }));
  } catch (error) {
    if (isOfflineFirestoreError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createOpportunity(
  uid: string,
  input: Omit<CommunityOpportunity, 'id' | 'createdByUid'>
): Promise<string> {
  const id = `opp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `communityOpportunities/${id}`;
  const payload: Record<string, unknown> = {
    title: input.title.trim().slice(0, 140),
    orgName: input.orgName.trim().slice(0, 120),
    type: input.type.trim().slice(0, 60),
    requiredDomain: input.requiredDomain.trim().slice(0, 80),
    minScore: Math.max(0, Math.min(100, Math.round(input.minScore))),
    estimatedStipendOrRoi: input.estimatedStipendOrRoi.trim().slice(0, 80),
    locationType: input.locationType.trim().slice(0, 60),
    description: input.description.trim().slice(0, 1000),
    createdByUid: uid,
  };
  if (input.track) payload.track = input.track;
  try {
    await setDoc(doc(db, 'communityOpportunities', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function initializeFlagshipCatalog(uid: string): Promise<{
  curriculaCreated: number;
  opportunitiesCreated: number;
}> {
  let curriculaCreated = 0;
  let opportunitiesCreated = 0;

  for (const cur of FLAGSHIP_CURRICULA) {
    const ref = doc(db, 'curricula', cur.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await createCurriculum(uid, cur);
      curriculaCreated += 1;
    }
  }

  for (const opp of FLAGSHIP_OPPORTUNITIES) {
    const { id, ...rest } = opp;
    const ref = doc(db, 'communityOpportunities', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      try {
        await setDoc(ref, { ...rest, createdByUid: uid });
        opportunitiesCreated += 1;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `communityOpportunities/${id}`);
      }
    }
  }

  return { curriculaCreated, opportunitiesCreated };
}

export async function fetchReceiptById(receiptId: string): Promise<SkillReceipt | null> {
  const cleanId = receiptId.trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
    return null;
  }
  const path = `receipts/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'receipts', cleanId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<SkillReceipt, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchRecentReceipts(_maxCount = 10): Promise<SkillReceipt[]> {
  // Public listing of receipts is disabled in Firestore rules to prevent enumeration/scraping.
  return [];
}

export async function fetchUserReceipts(uid: string): Promise<SkillReceipt[]> {
  const savedIds = readRememberedReceiptIds(uid);
  if (savedIds.length === 0) return [];
  const results = await Promise.all(
    savedIds.slice(0, 25).map(async (rid) => {
      try {
        return await fetchReceiptById(rid);
      } catch {
        return null;
      }
    })
  );
  return results.filter((rec): rec is SkillReceipt => Boolean(rec && rec.uid === uid));
}

export async function createSubmission(
  submission: Omit<Submission, 'id' | 'createdAt'>
): Promise<string> {
  const submissionId = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `submissions/${submissionId}`;
  try {
    const payload: Record<string, unknown> = {
      ...submission,
      createdAt: serverTimestamp(),
    };
    if (!payload.videoEvidenceId) delete payload.videoEvidenceId;
    if (!payload.curveballQuestion) delete payload.curveballQuestion;
    if (!payload.domain) delete payload.domain;
    if (!payload.checkType) delete payload.checkType;
    await setDoc(doc(db, 'submissions', submissionId), payload);
    return submissionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createReceipt(receipt: Omit<SkillReceipt, 'id'>): Promise<string> {
  const receiptId = receipt.serialNumber;
  const path = `receipts/${receiptId}`;
  const cleanReceipt: Record<string, unknown> = { ...receipt };
  delete cleanReceipt.id;
  if (!cleanReceipt.curveballQuestion) delete cleanReceipt.curveballQuestion;
  if (!cleanReceipt.curveballHashSha256) delete cleanReceipt.curveballHashSha256;
  if (!cleanReceipt.rubricSummary) delete cleanReceipt.rubricSummary;
  if (!cleanReceipt.testExecutionMode) delete cleanReceipt.testExecutionMode;
  try {
    await setDoc(doc(db, 'receipts', receiptId), cleanReceipt);
    rememberUserReceiptId(receipt.uid, receiptId);
    return receiptId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createApplication(params: {
  applicantUid: string;
  applicantName: string;
  applicantEmail: string;
  opportunityId: string;
  opportunityTitle: string;
  receiptId: string;
  receiptScore: number;
  receiptAttestationMode: 'SERVER_SIGNED' | 'INTEL_TDX_ENCLAVE' | 'LOCAL_CRYPTO_SANDBOX';
  videoEvidenceId: string;
  explanationText: string;
  applicantNote: string;
}): Promise<string> {
  const id = `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `applications/${id}`;
  try {
    await setDoc(doc(db, 'applications', id), {
      applicantUid: params.applicantUid,
      applicantName: params.applicantName.slice(0, 120),
      applicantEmail: params.applicantEmail.slice(0, 180),
      opportunityId: params.opportunityId,
      opportunityTitle: params.opportunityTitle.slice(0, 140),
      receiptId: params.receiptId.slice(0, 64),
      receiptScore: Math.max(0, Math.min(100, Number(params.receiptScore))),
      receiptAttestationMode: params.receiptAttestationMode,
      videoEvidenceId: params.videoEvidenceId.slice(0, 128),
      explanationText: params.explanationText.slice(0, 4000),
      applicantNote: params.applicantNote.slice(0, 1500),
      status: 'pending_human_review',
      reviewerUid: '',
      reviewerName: '',
      humanRubricNotes: '',
      createdAt: serverTimestamp(),
      reviewedAt: null,
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchMyApplications(uid: string): Promise<ApplicationRecord[]> {
  const path = 'applications';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('applicantUid', '==', uid), limit(50))
    );
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ApplicationRecord, 'id'>),
    }));
  } catch (error) {
    if (isOfflineFirestoreError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllApplicationsForReviewer(): Promise<ApplicationRecord[]> {
  const path = 'applications';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ApplicationRecord, 'id'>),
    }));
  } catch (error) {
    if (isOfflineFirestoreError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function submitHumanReviewVerdict(params: {
  applicationId: string;
  status: Exclude<ApplicationStatus, 'pending_human_review'>;
  reviewerUid: string;
  reviewerName: string;
  humanRubricNotes: string;
}): Promise<void> {
  const path = `applications/${params.applicationId}`;
  try {
    await updateDoc(doc(db, 'applications', params.applicationId), {
      status: params.status,
      reviewerUid: params.reviewerUid,
      reviewerName: params.reviewerName.slice(0, 120),
      humanRubricNotes: params.humanRubricNotes.trim().slice(0, 2000),
      reviewedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
