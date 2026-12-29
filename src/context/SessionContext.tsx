import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { DEMO_RECEIPT_ID, SEED_DEMO_RECEIPT } from '../data/seedData';
import { auth, db, googleProvider, testConnection } from '../lib/firebase';
import {
  fetchChallenges,
  fetchDemoReceiptFromServer,
  fetchOpportunities,
  fetchReceiptById,
  seedInitialDataIfEmpty,
  upsertUserProfile,
} from '../services/firestoreService';
import type {
  Challenge,
  CommunityOpportunity,
  JudgePreviewProfile,
  LocalSubmissionRecord,
  SkillReceipt,
  UserProfile,
} from '../types/skillcheck';

const JUDGE_STORAGE_KEY = 'skillcheck_judge_preview_v1';
const LOCAL_SUBMISSIONS_KEY = 'skillcheck_local_submissions_v1';
const LOCAL_RECEIPTS_KEY = 'skillcheck_local_receipts_v1';

const DEFAULT_JUDGE_PROFILE: JudgePreviewProfile = {
  uid: 'judge-preview-aarav',
  displayName: 'Aarav Sharma',
  subtitle: 'Aarav Sharma · CS Junior · Judge Preview',
  institution: 'State University · Honors CS',
  role: 'student',
  division: 'college_plus',
  isJudgePreview: true,
};

function loadStoredLocalSubmissions(): LocalSubmissionRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_SUBMISSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalSubmissionRecord[]) : [];
  } catch {
    return [];
  }
}

function loadStoredLocalReceipts(): SkillReceipt[] {
  try {
    const raw = localStorage.getItem(LOCAL_RECEIPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SkillReceipt[]) : [];
  } catch {
    return [];
  }
}

interface SessionContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  judgeMode: boolean;
  judgeProfile: JudgePreviewProfile | null;
  authError: string | null;
  firebaseStatus: 'checking' | 'connected' | 'offline' | 'error';
  challenges: Challenge[];
  challengesSource: 'firestore' | 'preview';
  opportunities: CommunityOpportunity[];
  opportunitiesSource: 'firestore' | 'preview';
  demoReceipt: SkillReceipt;
  demoReceiptSource: 'firestore' | 'preview';
  receiptChallengeTitles: string[];
  localSubmissions: LocalSubmissionRecord[];
  localReceipts: SkillReceipt[];
  catalogLoading: boolean;
  seeding: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  activateJudgeMode: () => void;
  exitJudgeMode: () => void;
  addLocalSubmission: (record: LocalSubmissionRecord) => void;
  addLocalReceipt: (receipt: SkillReceipt) => void;
  findLocalReceipt: (serialNumber: string) => SkillReceipt | null;
  refreshCatalogs: () => Promise<void>;
  clearAuthError: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [judgeMode, setJudgeMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(JUDGE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [localSubmissions, setLocalSubmissions] = useState<LocalSubmissionRecord[]>(
    loadStoredLocalSubmissions
  );
  const [localReceipts, setLocalReceipts] = useState<SkillReceipt[]>(loadStoredLocalReceipts);
  const [receiptChallengeTitles, setReceiptChallengeTitles] = useState<string[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [firebaseStatus, setFirebaseStatus] = useState<
    'checking' | 'connected' | 'offline' | 'error'
  >('checking');

  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [challengesSource, setChallengesSource] = useState<'firestore' | 'preview'>('preview');
  const [opportunities, setOpportunities] = useState<CommunityOpportunity[]>([]);
  const [opportunitiesSource, setOpportunitiesSource] = useState<'firestore' | 'preview'>(
    'preview'
  );
  const [demoReceipt, setDemoReceipt] = useState<SkillReceipt>(SEED_DEMO_RECEIPT);
  const [demoReceiptSource, setDemoReceiptSource] = useState<'firestore' | 'preview'>('preview');
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const refreshUserReceipts = useCallback(async (uid: string) => {
    try {
      const q = query(collection(db, 'receipts'), where('uid', '==', uid), limit(25));
      const snap = await getDocs(q);
      const titles = snap.docs
        .map((d) => (d.data() as Partial<SkillReceipt>).challengeTitle || '')
        .filter(Boolean);
      setReceiptChallengeTitles(titles);
    } catch {
      setReceiptChallengeTitles([]);
    }
  }, []);

  const refreshCatalogs = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const [challengeRes, oppRes, signedDemo, firestoreDemo] = await Promise.all([
        fetchChallenges(),
        fetchOpportunities(),
        fetchDemoReceiptFromServer(),
        fetchReceiptById(DEMO_RECEIPT_ID),
      ]);
      setChallenges(challengeRes.items);
      setChallengesSource(challengeRes.source);
      setOpportunities(oppRes.items);
      setOpportunitiesSource(oppRes.source);
      if (signedDemo) {
        setDemoReceipt(signedDemo);
        setDemoReceiptSource(firestoreDemo.source === 'firestore' ? 'firestore' : 'preview');
      } else if (firestoreDemo.receipt) {
        setDemoReceipt(firestoreDemo.receipt);
        setDemoReceiptSource(firestoreDemo.source === 'firestore' ? 'firestore' : 'preview');
      }
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const status = await testConnection();
      if (active) setFirebaseStatus(status);
      await refreshCatalogs();
    })();
    return () => {
      active = false;
    };
  }, [refreshCatalogs]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setProfile(null);
        setReceiptChallengeTitles([]);
        return;
      }

      setAuthError(null);
      try {
        const syncedProfile = await upsertUserProfile(currentUser);
        setProfile(syncedProfile);
      } catch (err) {
        console.error('Could not sync user profile:', err);
      }

      // Idempotent initial seed once an authenticated user connects
      try {
        setSeeding(true);
        await seedInitialDataIfEmpty();
      } catch (err) {
        console.error('Seeding check skipped:', err);
      } finally {
        setSeeding(false);
        await Promise.all([refreshCatalogs(), refreshUserReceipts(currentUser.uid)]);
      }
    });

    return unsubscribe;
  }, [refreshCatalogs, refreshUserReceipts]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setJudgeMode(false);
      try {
        localStorage.removeItem(JUDGE_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        return;
      }
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google sign-in could not be completed. Please retry.'
      );
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out cleanly.');
    }
  }, []);

  const activateJudgeMode = useCallback(() => {
    setJudgeMode(true);
    setAuthError(null);
    try {
      localStorage.setItem(JUDGE_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const exitJudgeMode = useCallback(() => {
    setJudgeMode(false);
    try {
      localStorage.removeItem(JUDGE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const addLocalSubmission = useCallback((record: LocalSubmissionRecord) => {
    setLocalSubmissions((prev) => {
      const next = [record, ...prev.filter((r) => r.id !== record.id)].slice(0, 20);
      try {
        localStorage.setItem(LOCAL_SUBMISSIONS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const addLocalReceipt = useCallback((receipt: SkillReceipt) => {
    setLocalReceipts((prev) => {
      const next = [
        receipt,
        ...prev.filter((r) => r.serialNumber !== receipt.serialNumber),
      ].slice(0, 25);
      try {
        localStorage.setItem(LOCAL_RECEIPTS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    setReceiptChallengeTitles((prev) =>
      prev.includes(receipt.challengeTitle) ? prev : [...prev, receipt.challengeTitle]
    );
  }, []);

  const findLocalReceipt = useCallback(
    (serialNumber: string): SkillReceipt | null => {
      const clean = serialNumber.trim();
      return localReceipts.find((r) => r.serialNumber === clean) || null;
    },
    [localReceipts]
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<SessionContextValue>(
    () => ({
      authReady,
      user,
      profile,
      judgeMode,
      judgeProfile: judgeMode && !user ? DEFAULT_JUDGE_PROFILE : null,
      authError,
      firebaseStatus,
      challenges,
      challengesSource,
      opportunities,
      opportunitiesSource,
      demoReceipt,
      demoReceiptSource,
      receiptChallengeTitles,
      localSubmissions,
      localReceipts,
      catalogLoading,
      seeding,
      signInWithGoogle,
      signOutUser,
      activateJudgeMode,
      exitJudgeMode,
      addLocalSubmission,
      addLocalReceipt,
      findLocalReceipt,
      refreshCatalogs,
      clearAuthError,
    }),
    [
      authReady,
      user,
      profile,
      judgeMode,
      authError,
      firebaseStatus,
      challenges,
      challengesSource,
      opportunities,
      opportunitiesSource,
      demoReceipt,
      demoReceiptSource,
      receiptChallengeTitles,
      localSubmissions,
      localReceipts,
      catalogLoading,
      seeding,
      signInWithGoogle,
      signOutUser,
      activateJudgeMode,
      exitJudgeMode,
      addLocalSubmission,
      addLocalReceipt,
      findLocalReceipt,
      refreshCatalogs,
      clearAuthError,
    ]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used inside SessionProvider');
  }
  return ctx;
}
