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
import { FLAGSHIP_CURRICULA, FLAGSHIP_OPPORTUNITIES } from '../data/flagshipCurricula';
import { auth, googleProvider, testConnection } from '../lib/firebase';
import {
  checkIsReviewerInFirestore,
  fetchChallenges,
  fetchCurricula,
  fetchOpportunities,
  fetchRecentReceipts,
  fetchUserReceipts,
  rememberUserReceiptId,
  updateUserDomain,
  upsertUserProfile,
} from '../services/firestoreService';
import type {
  Challenge,
  CommunityOpportunity,
  Curriculum,
  SkillDomain,
  SkillReceipt,
  UserProfile,
} from '../types/skillcheck';

interface ReviewerClaimResult {
  verified: boolean;
  customClaimsApplied: boolean;
  claimsNote: string;
}

interface SessionContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  selectedDomain: SkillDomain;
  hasChosenDomain: boolean;
  domainOnboardingNeeded: boolean;
  domainUpdating: boolean;
  tokenClaimRole: 'student' | 'reviewer';
  isFirestoreReviewer: boolean;
  reviewerPass: string | null;
  reviewerClaimsNote: string | null;
  isReviewerVerified: boolean;
  authError: string | null;
  firebaseStatus: 'checking' | 'connected' | 'offline' | 'error';
  curricula: Curriculum[];
  filteredCurricula: Curriculum[];
  challenges: Challenge[];
  opportunities: CommunityOpportunity[];
  filteredOpportunities: CommunityOpportunity[];
  recentReceipts: SkillReceipt[];
  userReceipts: SkillReceipt[];
  receiptChallengeTitles: string[];
  catalogLoading: boolean;
  catalogError: string | null;
  signInWithGoogle: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
  selectDomain: (domain: SkillDomain) => Promise<void>;
  claimReviewerAccess: (inviteCode: string) => Promise<ReviewerClaimResult>;
  clearReviewerPass: () => void;
  refreshCatalogs: () => Promise<void>;
  refreshUserReceipts: (uid?: string) => Promise<void>;
  addSessionCurriculum: (curriculum: Curriculum) => void;
  addCreatedReceipt: (receipt: SkillReceipt) => void;
  clearAuthError: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function normalizeDomain(raw?: string | null): SkillDomain | null {
  if (raw === 'Technology' || raw === 'Biology' || raw === 'Commerce' || raw === 'Arts') {
    return raw;
  }
  return null;
}

function inferTrackFromDomain(domain: string): SkillDomain | null {
  const lower = domain.toLowerCase();
  if (lower === 'technology' || lower.includes('frontend') || lower.includes('algorithm') || lower.includes('security') || lower.includes('ai') || lower.includes('ml')) {
    return 'Technology';
  }
  if (lower === 'biology' || lower.includes('bio') || lower.includes('genom')) {
    return 'Biology';
  }
  if (lower === 'commerce' || lower.includes('business') || lower.includes('hr') || lower.includes('strategy') || lower.includes('gtm')) {
    return 'Commerce';
  }
  if (lower === 'arts' || lower.includes('ux') || lower.includes('design') || lower.includes('product')) {
    return 'Arts';
  }
  return null;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [guestDomain, setGuestDomain] = useState<SkillDomain>('Technology');
  const [domainUpdating, setDomainUpdating] = useState(false);

  // Authoritative reviewer membership via Firestore reviewers/{uid} + in-memory server-verified invite pass
  const [tokenClaimRole, setTokenClaimRole] = useState<'student' | 'reviewer'>('student');
  const [isFirestoreReviewer, setIsFirestoreReviewer] = useState(false);
  const [reviewerPass, setReviewerPass] = useState<string | null>(null);
  const [reviewerClaimsNote, setReviewerClaimsNote] = useState<string | null>(null);

  const [authError, setAuthError] = useState<string | null>(null);
  const [firebaseStatus, setFirebaseStatus] = useState<
    'checking' | 'connected' | 'offline' | 'error'
  >('checking');

  const [firestoreCurricula, setFirestoreCurricula] = useState<Curriculum[]>([]);
  const [sessionCurricula, setSessionCurricula] = useState<Curriculum[]>([]);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [opportunities, setOpportunities] = useState<CommunityOpportunity[]>([]);
  const [recentReceipts, setRecentReceipts] = useState<SkillReceipt[]>([]);
  const [userReceipts, setUserReceipts] = useState<SkillReceipt[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const refreshUserReceipts = useCallback(
    async (explicitUid?: string) => {
      const targetUid = explicitUid || user?.uid;
      if (!targetUid) {
        setUserReceipts([]);
        return;
      }
      try {
        const docs = await fetchUserReceipts(targetUid);
        setUserReceipts(docs);
      } catch (err) {
        console.error('Could not load user receipts:', err);
        setUserReceipts([]);
      }
    },
    [user?.uid]
  );

  const refreshCatalogs = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const [curriculaList, challengeList, oppList, publicReceipts] = await Promise.all([
        fetchCurricula(),
        fetchChallenges(),
        fetchOpportunities(),
        fetchRecentReceipts(10),
      ]);
      setFirestoreCurricula(curriculaList);
      setChallenges(challengeList);
      setOpportunities(oppList);
      setRecentReceipts(publicReceipts);
      setFirebaseStatus('connected');
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : 'Unable to load catalog records from Cloud Firestore.'
      );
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
        setProfileLoaded(false);
        setUserReceipts([]);
        setTokenClaimRole('student');
        setIsFirestoreReviewer(false);
        setReviewerPass(null);
        setReviewerClaimsNote(null);
        return;
      }

      setAuthError(null);
      setProfileLoaded(false);
      try {
        const [syncedProfile, tokenResult, reviewerDocExists] = await Promise.all([
          upsertUserProfile(currentUser),
          currentUser.getIdTokenResult(),
          checkIsReviewerInFirestore(currentUser.uid),
        ]);
        setProfile(syncedProfile);
        setTokenClaimRole(tokenResult.claims.role === 'reviewer' ? 'reviewer' : 'student');
        setIsFirestoreReviewer(reviewerDocExists);
      } catch (err) {
        console.error('Could not sync user profile:', err);
        setAuthError(
          err instanceof Error ? err.message : 'Unable to sync profile with Cloud Firestore.'
        );
      } finally {
        setProfileLoaded(true);
      }

      await refreshUserReceipts(currentUser.uid);
    });

    return unsubscribe;
  }, [refreshUserReceipts]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      return true;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') return false;
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google sign-in could not be completed. Please retry.'
      );
      return false;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    try {
      setReviewerPass(null);
      setReviewerClaimsNote(null);
      setTokenClaimRole('student');
      setIsFirestoreReviewer(false);
      await signOut(auth);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign out cleanly.');
    }
  }, []);

  const selectDomain = useCallback(
    async (domain: SkillDomain) => {
      setGuestDomain(domain);
      if (!user) return;
      setDomainUpdating(true);
      setAuthError(null);
      try {
        await updateUserDomain(user.uid, domain);
        setProfile((prev) => (prev ? { ...prev, selectedDomain: domain } : prev));
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Could not save selected domain to Cloud Firestore.'
        );
      } finally {
        setDomainUpdating(false);
      }
    },
    [user]
  );

  const claimReviewerAccess = useCallback(
    async (inviteCode: string): Promise<ReviewerClaimResult> => {
      if (!user) {
        throw new Error('Sign in with Google before entering a recruiter or judge invite code.');
      }
      const idToken = await user.getIdToken();
      const response = await fetch('/api/auth/claim-reviewer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ inviteCode }),
        signal: AbortSignal.timeout(12000),
      });
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        verified?: boolean;
        reviewerPass?: string;
        customClaimsApplied?: boolean;
        claimsNote?: string;
      } | null;

      if (!response.ok || !body?.verified || !body.reviewerPass) {
        throw new Error(body?.error || `Invite verification failed (HTTP ${response.status}).`);
      }

      // Refresh ID token immediately in case custom claims are active on the account
      const refreshed = await user.getIdTokenResult(true);
      const claimActive = refreshed.claims.role === 'reviewer' || Boolean(body.customClaimsApplied);
      if (claimActive) {
        setTokenClaimRole('reviewer');
      }

      setReviewerPass(body.reviewerPass);
      setReviewerClaimsNote(body.claimsNote || null);

      return {
        verified: true,
        customClaimsApplied: claimActive,
        claimsNote: body.claimsNote || '',
      };
    },
    [user]
  );

  const clearReviewerPass = useCallback(() => {
    setReviewerPass(null);
    setReviewerClaimsNote(null);
  }, []);

  const addSessionCurriculum = useCallback((curriculum: Curriculum) => {
    setSessionCurricula((prev) =>
      prev.some((c) => c.id === curriculum.id) ? prev : [curriculum, ...prev]
    );
  }, []);

  const addCreatedReceipt = useCallback((receipt: SkillReceipt) => {
    rememberUserReceiptId(receipt.uid, receipt.serialNumber);
    setUserReceipts((prev) =>
      prev.some((r) => r.serialNumber === receipt.serialNumber) ? prev : [receipt, ...prev]
    );
    setRecentReceipts((prev) =>
      prev.some((r) => r.serialNumber === receipt.serialNumber)
        ? prev
        : [receipt, ...prev].slice(0, 10)
    );
  }, []);

  // Merge Firestore curricula + flagship blueprints + session-generated roles without duplicating IDs
  const curricula = useMemo<Curriculum[]>(() => {
    const byId = new Map<string, Curriculum>();
    for (const c of FLAGSHIP_CURRICULA) byId.set(c.id, c);
    for (const c of firestoreCurricula) byId.set(c.id, c);
    for (const c of sessionCurricula) byId.set(c.id, c);
    return Array.from(byId.values());
  }, [firestoreCurricula, sessionCurricula]);

  const effectiveOpportunities = useMemo<CommunityOpportunity[]>(() => {
    const byId = new Map<string, CommunityOpportunity>();
    for (const o of FLAGSHIP_OPPORTUNITIES) byId.set(o.id, o);
    for (const o of opportunities) byId.set(o.id, o);
    return Array.from(byId.values());
  }, [opportunities]);

  const profileDomain = normalizeDomain(profile?.selectedDomain);
  const selectedDomain: SkillDomain = profileDomain || guestDomain;
  const hasChosenDomain = Boolean(profileDomain);
  const domainOnboardingNeeded = Boolean(user && profileLoaded && profile && !profileDomain);

  const filteredCurricula = useMemo(
    () => curricula.filter((c) => c.domain === selectedDomain),
    [curricula, selectedDomain]
  );

  const filteredOpportunities = useMemo(
    () =>
      effectiveOpportunities.filter((opp) => {
        const oppTrack = opp.track || inferTrackFromDomain(opp.requiredDomain);
        return oppTrack === selectedDomain;
      }),
    [effectiveOpportunities, selectedDomain]
  );

  const isReviewerVerified =
    isFirestoreReviewer || tokenClaimRole === 'reviewer' || Boolean(reviewerPass);

  const receiptChallengeTitles = useMemo<string[]>(() => {
    return Array.from(new Set(userReceipts.map((r) => r.challengeTitle)));
  }, [userReceipts]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<SessionContextValue>(
    () => ({
      authReady,
      user,
      profile,
      selectedDomain,
      hasChosenDomain,
      domainOnboardingNeeded,
      domainUpdating,
      tokenClaimRole,
      isFirestoreReviewer,
      reviewerPass,
      reviewerClaimsNote,
      isReviewerVerified,
      authError,
      firebaseStatus,
      curricula,
      filteredCurricula,
      challenges,
      opportunities: effectiveOpportunities,
      filteredOpportunities,
      recentReceipts,
      userReceipts,
      receiptChallengeTitles,
      catalogLoading,
      catalogError,
      signInWithGoogle,
      signOutUser,
      selectDomain,
      claimReviewerAccess,
      clearReviewerPass,
      refreshCatalogs,
      refreshUserReceipts,
      addSessionCurriculum,
      addCreatedReceipt,
      clearAuthError,
    }),
    [
      authReady,
      user,
      profile,
      selectedDomain,
      hasChosenDomain,
      domainOnboardingNeeded,
      domainUpdating,
      tokenClaimRole,
      isFirestoreReviewer,
      reviewerPass,
      reviewerClaimsNote,
      isReviewerVerified,
      authError,
      firebaseStatus,
      curricula,
      filteredCurricula,
      challenges,
      effectiveOpportunities,
      filteredOpportunities,
      recentReceipts,
      userReceipts,
      receiptChallengeTitles,
      catalogLoading,
      catalogError,
      signInWithGoogle,
      signOutUser,
      selectDomain,
      claimReviewerAccess,
      clearReviewerPass,
      refreshCatalogs,
      refreshUserReceipts,
      addSessionCurriculum,
      addCreatedReceipt,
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
