import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import {
  verifyReceiptWithWebCrypto,
  type ReceiptVerificationSteps,
} from '../../shared/receiptCrypto';
import { useSession } from '../context/SessionContext';
import {
  createCurriculum,
  createOpportunity,
  fetchAllApplicationsForReviewer,
  fetchReceiptById,
  initializeFlagshipCatalog,
  submitHumanReviewVerdict,
} from '../services/firestoreService';
import {
  loadAndVerifyEvidenceVideo,
  type LoadedEvidenceVideo,
} from '../services/videoEvidenceService';
import {
  SKILL_DOMAINS,
  type ApplicationRecord,
  type ApplicationStatus,
  type CheckType,
  type Curriculum,
  type SkillDomain,
  type SkillReceipt,
  type TelemetryMilestone,
} from '../types/skillcheck';

type DeskTab = 'queue' | 'author';
type QueueFilter = 'pending' | 'reviewed' | 'all';

function formatClock(totalSeconds: number) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function statusPillClass(status: ApplicationStatus) {
  if (status === 'approved') return 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300';
  if (status === 'revision_requested') return 'border-amber-400/35 bg-amber-500/12 text-amber-300';
  if (status === 'rejected') return 'border-red-400/35 bg-red-500/12 text-red-300';
  return 'border-white/[0.16] bg-white/[0.06] text-[#F5F5F5]';
}

function statusLabel(status: ApplicationStatus) {
  if (status === 'approved') return 'Approved';
  if (status === 'revision_requested') return 'Revision Requested';
  if (status === 'rejected') return 'Rejected';
  return 'Pending Review';
}

// Required Starter-Tier Firestore reviewer allowlist
const STARTER_TIER_REVIEWER_EMAILS = new Set([
  'suyash.creates1@gmail.com',
  'judge@skillcheck.demo',
]);

function isPermissionDeniedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  return lower.includes('permission') || lower.includes('insufficient permissions');
}

export function ReviewPage() {
  const {
    user,
    profile,
    isReviewerVerified,
    tokenClaimRole,
    reviewerPass,
    reviewerClaimsNote,
    claimReviewerAccess,
    clearReviewerPass,
    curricula,
    opportunities,
    signInWithGoogle,
    refreshCatalogs,
    addSessionCurriculum,
  } = useSession();

  const [inviteCode, setInviteCode] = useState('');
  const [claimingAccess, setClaimingAccess] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [tab, setTab] = useState<DeskTab>('queue');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('pending');
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedAppId, setSelectedAppId] = useState<string>('');
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierReceipt, setDossierReceipt] = useState<SkillReceipt | null>(null);
  const [dossierCrypto, setDossierCrypto] = useState<ReceiptVerificationSteps | null>(null);
  const [dossierVideo, setDossierVideo] = useState<LoadedEvidenceVideo | null>(null);
  const [dossierVideoError, setDossierVideoError] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [rubricNotes, setRubricNotes] = useState('');
  const [submittingVerdict, setSubmittingVerdict] = useState(false);

  const [initializing, setInitializing] = useState(false);

  const [genRoleTitle, setGenRoleTitle] = useState('');
  const [genDomain, setGenDomain] = useState<SkillDomain>('Technology');
  const [genCheckType, setGenCheckType] = useState<CheckType>('code_and_video');
  const [generatingRole, setGeneratingRole] = useState(false);
  const [generatedPreview, setGeneratedPreview] = useState<Curriculum | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  const [opTitle, setOpTitle] = useState('');
  const [opOrg, setOpOrg] = useState('');
  const [opType, setOpType] = useState('Paid Campus Lab Assistant');
  const [opTrack, setOpTrack] = useState<SkillDomain>('Technology');
  const [opDomain, setOpDomain] = useState('Technology');
  const [opMinScore, setOpMinScore] = useState(75);
  const [opStipend, setOpStipend] = useState('');
  const [opLocation, setOpLocation] = useState('Hybrid');
  const [opDescription, setOpDescription] = useState('');
  const [creatingOpp, setCreatingOpp] = useState(false);

  const hasCustomClaim = tokenClaimRole === 'reviewer';
  const isAllowlistedEmail = Boolean(
    user?.emailVerified &&
      user.email &&
      STARTER_TIER_REVIEWER_EMAILS.has(user.email.toLowerCase())
  );
  const hasFirestoreReviewerAccess = hasCustomClaim || isAllowlistedEmail;

  const loadQueue = useCallback(async () => {
    if (!user || !isReviewerVerified) {
      setApplications([]);
      return;
    }
    if (!hasFirestoreReviewerAccess) {
      setApplications([]);
      setQueueError(null);
      return;
    }
    setLoadingQueue(true);
    setQueueError(null);
    try {
      const list = await fetchAllApplicationsForReviewer();
      setApplications(list);
      if (list.length > 0 && !selectedAppId) {
        setSelectedAppId(list[0].id);
      }
    } catch (err) {
      if (isPermissionDeniedError(err) && !hasCustomClaim) {
        setQueueError(
          'Firestore denied queue read. On the Starter Tier, queue reads and verdict writes require an allowlisted reviewer email or a persistent role="reviewer" custom claim.'
        );
      } else {
        setQueueError(
          err instanceof Error ? err.message : 'Could not fetch applications from Cloud Firestore.'
        );
      }
    } finally {
      setLoadingQueue(false);
    }
  }, [user, isReviewerVerified, hasFirestoreReviewerAccess, selectedAppId, hasCustomClaim]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleGenDomainChange = (next: SkillDomain) => {
    setGenDomain(next);
    setGenCheckType(next === 'Technology' || next === 'Biology' ? 'code_and_video' : 'case_and_video');
  };

  const handleClaimReviewer = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = inviteCode.trim();
    if (!cleaned) {
      setInviteError('Enter your recruiter invite code.');
      return;
    }
    setClaimingAccess(true);
    setInviteError(null);
    try {
      const res = await claimReviewerAccess(cleaned);
      setInviteCode('');
      setNotice(
        res.customClaimsApplied
          ? 'Reviewer access verified with persistent Firebase Auth custom claim.'
          : 'Reviewer invite code verified for this session.'
      );
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Unable to verify invite code.');
    } finally {
      setClaimingAccess(false);
    }
  };

  const filteredApps = useMemo(() => {
    if (queueFilter === 'pending') {
      return applications.filter((a) => a.status === 'pending_human_review');
    }
    if (queueFilter === 'reviewed') {
      return applications.filter((a) => a.status !== 'pending_human_review');
    }
    return applications;
  }, [applications, queueFilter]);

  const selectedApp = useMemo(
    () => applications.find((a) => a.id === selectedAppId) || null,
    [applications, selectedAppId]
  );

  const isSelfApplication = Boolean(user && selectedApp && selectedApp.applicantUid === user.uid);

  useEffect(() => {
    if (!selectedApp) {
      setDossierReceipt(null);
      setDossierCrypto(null);
      setDossierVideo((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return null;
      });
      setDossierVideoError(null);
      setRubricNotes('');
      return;
    }

    let active = true;
    setDossierLoading(true);
    setDossierVideoError(null);
    setRubricNotes(selectedApp.humanRubricNotes || '');

    (async () => {
      try {
        const rec = await fetchReceiptById(selectedApp.receiptId);
        if (!active) return;
        setDossierReceipt(rec);
        if (rec) {
          setStepIndex(Math.max(0, (rec.processMilestones?.length || 1) - 1));
          const cryptoCheck = await verifyReceiptWithWebCrypto(rec);
          if (active) setDossierCrypto(cryptoCheck);
        } else {
          setDossierCrypto(null);
        }

        const vidId = selectedApp.videoEvidenceId || rec?.videoEvidenceId || '';
        if (vidId) {
          try {
            const loaded = await loadAndVerifyEvidenceVideo(vidId, rec?.videoHashSha256);
            if (!active) {
              if (loaded?.blobUrl) URL.revokeObjectURL(loaded.blobUrl);
              return;
            }
            setDossierVideo((prev) => {
              if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
              return loaded;
            });
          } catch (vidErr) {
            if (active) {
              setDossierVideo(null);
              setDossierVideoError(
                vidErr instanceof Error ? vidErr.message : 'Unable to load video evidence chunks.'
              );
            }
          }
        } else {
          setDossierVideo((prev) => {
            if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
            return null;
          });
        }
      } catch (err) {
        if (active) {
          setQueueError(err instanceof Error ? err.message : 'Could not load dossier evidence.');
        }
      } finally {
        if (active) setDossierLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [selectedApp]);

  const handleVerdict = async (status: Exclude<ApplicationStatus, 'pending_human_review'>) => {
    if (!user || !selectedApp) return;
    if (selectedApp.applicantUid === user.uid) {
      setQueueError('Self-approval blocked: you cannot review your own submission.');
      return;
    }
    setSubmittingVerdict(true);
    setQueueError(null);
    setNotice(null);
    try {
      const reviewerName = profile?.displayName || user.displayName || 'Human Reviewer';
      await submitHumanReviewVerdict({
        applicationId: selectedApp.id,
        status,
        reviewerUid: user.uid,
        reviewerName,
        humanRubricNotes: rubricNotes,
      });
      setApplications((prev) =>
        prev.map((a) =>
          a.id === selectedApp.id
            ? {
                ...a,
                status,
                reviewerUid: user.uid,
                reviewerName,
                humanRubricNotes: rubricNotes.trim(),
                reviewedAt: new Date().toISOString(),
              }
            : a
        )
      );
      setNotice(`Application ${selectedApp.id} updated to ${statusLabel(status)}.`);
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : 'Unable to save human review verdict.');
    } finally {
      setSubmittingVerdict(false);
    }
  };

  const handleInitFlagship = async () => {
    if (!user) return;
    setInitializing(true);
    setQueueError(null);
    setNotice(null);
    try {
      const res = await initializeFlagshipCatalog(user.uid);
      await refreshCatalogs();
      setNotice(
        `Initialized ${res.curriculaCreated} curriculum blueprint(s) and ${res.opportunitiesCreated} opportunity role(s) in Cloud Firestore.`
      );
    } catch (err) {
      if (isPermissionDeniedError(err) && !hasCustomClaim) {
        setQueueError(
          'Firestore blocked writing to curricula/communityOpportunities because this account lacks reviewer write permissions. The flagship blueprints remain available in /workspace.'
        );
      } else {
        setQueueError(
          err instanceof Error ? err.message : 'Could not initialize flagship catalog in Firestore.'
        );
      }
    } finally {
      setInitializing(false);
    }
  };

  const handleGenerateRole = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const trimmedTitle = genRoleTitle.trim();
    if (trimmedTitle.length < 3) {
      setGenError('Enter a role title of at least 3 characters.');
      return;
    }

    setGeneratingRole(true);
    setGenError(null);
    setNotice(null);
    setGeneratedPreview(null);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 26000);

    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/curricula/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          ...(reviewerPass ? { 'X-Reviewer-Pass': reviewerPass } : {}),
        },
        body: JSON.stringify({
          roleTitle: trimmedTitle,
          domain: genDomain,
          checkType: genCheckType,
        }),
        signal: controller.signal,
      });

      const body = (await res.json().catch(() => null)) as {
        curriculum?: Curriculum;
        error?: string;
      } | null;

      if (!res.ok || !body?.curriculum) {
        throw new Error(body?.error || `Role generation failed (HTTP ${res.status}).`);
      }

      const generated = body.curriculum;
      setGeneratedPreview(generated);

      try {
        await createCurriculum(user.uid, generated);
        await refreshCatalogs();
        setNotice(
          `Generated and saved "${generated.title}" (${generated.domain}) to Cloud Firestore.`
        );
      } catch (saveErr) {
        addSessionCurriculum(generated);
        if (isPermissionDeniedError(saveErr) && !hasFirestoreReviewerAccess) {
          setNotice(
            `Generated "${generated.title}" for live preview in /workspace. Saving to Cloud Firestore requires an allowlisted reviewer account.`
          );
        } else {
          setNotice(
            `Generated "${generated.title}" for this session. Firestore note: ${
              saveErr instanceof Error ? saveErr.message : 'unavailable'
            }`
          );
        }
      }
      setGenRoleTitle('');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setGenError('Role generation timed out after 26s. Please retry.');
      } else {
        setGenError(err instanceof Error ? err.message : 'Could not generate role blueprint.');
      }
    } finally {
      window.clearTimeout(timer);
      setGeneratingRole(false);
    }
  };

  const handleCreateOpportunity = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreatingOpp(true);
    setQueueError(null);
    setNotice(null);
    try {
      const id = await createOpportunity(user.uid, {
        title: opTitle,
        orgName: opOrg,
        type: opType,
        track: opTrack,
        requiredDomain: opDomain,
        minScore: opMinScore,
        estimatedStipendOrRoi: opStipend,
        locationType: opLocation,
        description: opDescription,
      });
      await refreshCatalogs();
      setNotice(`Published opportunity "${opTitle}" (${id}) to Cloud Firestore.`);
      setOpTitle('');
      setOpOrg('');
      setOpStipend('');
      setOpDescription('');
    } catch (err) {
      setQueueError(
        err instanceof Error ? err.message : 'Failed to create opportunity in Cloud Firestore.'
      );
    } finally {
      setCreatingOpp(false);
    }
  };

  const milestones: TelemetryMilestone[] = useMemo(() => {
    if (dossierReceipt?.processMilestones?.length) {
      return dossierReceipt.processMilestones;
    }
    return [
      {
        timestampSec: 0,
        eventType: 'start',
        testsPassed: 0,
        totalTests: 3,
        summary: 'No detailed milestones captured on this credential.',
      },
    ];
  }, [dossierReceipt]);

  const safeStep = Math.min(stepIndex, milestones.length - 1);
  const currentMilestone = milestones[safeStep];

  if (!user) {
    return (
      <div className="max-w-[880px] mx-auto px-5 sm:px-8 py-16">
        <div className="glass-panel rounded-[12px] p-10 space-y-5">
          <p className="text-[12px] font-medium text-[#C6FF4D]">
            Reviewer Desk
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-[#F5F5F5]">
            Candidate Review &amp; Role Studio
          </h1>
          <p className="text-[14px] text-[#A4A8B0] max-w-[58ch] leading-relaxed">
            Sign in with Google first, then verify your reviewer invite code to inspect incoming candidate dossiers or author custom role blueprints.
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="px-5 py-2.5 text-[13px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[8px] hover:bg-[#B6F039] cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  if (!isReviewerVerified) {
    return (
      <div className="max-w-[720px] mx-auto px-5 sm:px-8 py-16">
        <div className="glass-panel rounded-[12px] p-8 sm:p-10 space-y-6">
          <div className="space-y-2 pb-5 border-b border-white/[0.08]">
            <p className="text-[12px] font-medium text-[#C6FF4D]">
              Access Gate
            </p>
            <h1 className="text-3xl font-semibold tracking-[-0.025em] text-[#F5F5F5]">
              Reviewer Desk Sign-In
            </h1>
            <p className="text-[13.5px] leading-relaxed text-[#A4A8B0] max-w-[58ch]">
              Enter your server-verified recruiter invite code to unlock the candidate review pipeline and custom role generator.
            </p>
          </div>

          <form onSubmit={(e) => void handleClaimReviewer(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="reviewer-invite-code"
                className="block text-[12px] font-medium text-[#A4A8B0]"
              >
                Invite Code
              </label>
              <input
                id="reviewer-invite-code"
                type="password"
                autoComplete="off"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="Enter reviewer invite code"
                className="w-full px-3.5 py-2.5 text-[14px] font-mono bg-[#0B0D11]/95 border border-white/[0.12] rounded-[8px] text-[#F5F5F5] focus:outline-none focus:border-[#C6FF4D]/55"
              />
            </div>

            {inviteError && (
              <div className="p-3.5 border border-red-500/35 bg-red-950/45 rounded-[8px] text-[12.5px] text-red-200">
                {inviteError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={claimingAccess}
                className="px-5 py-2.5 text-[13px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[8px] hover:bg-[#B6F039] cursor-pointer disabled:opacity-50"
              >
                {claimingAccess ? 'Verifying…' : 'Unlock Reviewer Desk'}
              </button>
              <Link
                to="/workspace"
                className="px-4 py-2.5 text-[13px] font-medium border border-white/[0.14] text-[#F5F5F5] rounded-[8px] hover:border-white/[0.28]"
              >
                Back to Workspace
              </Link>
            </div>
          </form>

          <p className="text-[12px] text-[#A4A8B0] pt-4 border-t border-white/[0.08]">
            Invite codes are verified server-side with timing-safe comparison. Firestore security rules enforce reviewer authorization and block self-approval.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12 space-y-6">
      {/* Header */}
      <div className="pb-6 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-medium text-[#C6FF4D]">
            Executive ATS · Human Review Pipeline
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-[#F5F5F5] mt-1.5">
            Reviewer Desk
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-end">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium px-2.5 py-1.5 border border-[#C6FF4D]/35 bg-[#C6FF4D]/10 text-[#C6FF4D] rounded-[6px]">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            {hasCustomClaim
              ? 'Reviewer Claim'
              : isAllowlistedEmail
                ? 'Authorized Reviewer'
                : 'Generator Pass Active'}
          </span>
          {!hasCustomClaim && (
            <button
              type="button"
              onClick={clearReviewerPass}
              className="px-3 py-1.5 text-[12px] font-medium border border-white/[0.12] bg-[#111318]/80 text-[#A4A8B0] rounded-[6px] hover:text-[#F5F5F5] hover:border-white/[0.26] cursor-pointer"
            >
              Lock Desk
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="px-3.5 py-1.5 text-[12px] font-medium border border-white/[0.14] bg-[#111318]/80 text-[#F5F5F5] rounded-[6px] hover:border-white/[0.28] cursor-pointer"
          >
            Refresh Queue
          </button>
        </div>
      </div>

      {/* Access Notice Banner */}
      {!hasFirestoreReviewerAccess && (
        <div className="p-4 border border-amber-400/35 bg-amber-950/30 rounded-[8px] text-[12.5px] leading-relaxed text-amber-100/90 space-y-1">
          <p className="font-semibold text-amber-300">
            Session Access Notice ({user.email || 'Unlisted Account'})
          </p>
          <p className="text-[#A4A8B0]">
            Your invite code unlocked the <strong className="text-[#F5F5F5]">Role Generator</strong> for this session so you can create and preview custom blueprints in <code className="font-mono text-[#F5F5F5]">/workspace</code>. Reading the Firestore review queue or saving verdicts requires an allowlisted reviewer email or a <code className="font-mono text-[#F5F5F5]">role=&quot;reviewer&quot;</code> custom claim.
          </p>
        </div>
      )}
      {hasFirestoreReviewerAccess && !hasCustomClaim && reviewerClaimsNote && (
        <div className="p-3.5 border border-white/[0.1] bg-[#111318]/80 rounded-[8px] text-[12.5px] text-[#A4A8B0]">
          Signed in as authorized reviewer <strong className="text-[#F5F5F5]">{user.email}</strong>. Queue reads, verdicts (with anti-self-approval), and curriculum writes are enabled.
        </div>
      )}

      {notice && (
        <div className="p-3.5 border border-emerald-400/35 bg-emerald-950/35 rounded-[8px] text-[12.5px] text-emerald-200 flex items-center justify-between gap-4">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-mono text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}
      {queueError && (
        <div className="p-3.5 border border-red-400/35 bg-red-950/40 rounded-[8px] text-[12.5px] text-red-200 flex items-center justify-between gap-4">
          <span>{queueError}</span>
          <button type="button" onClick={() => setQueueError(null)} className="font-mono text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Desk Tabs */}
      <div className="border-b border-white/[0.08] flex flex-wrap gap-7 text-[13px] font-medium">
        <button
          type="button"
          onClick={() => setTab('queue')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'queue'
              ? 'text-[#F5F5F5] border-[#C6FF4D]'
              : 'text-[#A4A8B0] border-transparent hover:text-[#F5F5F5]'
          }`}
        >
          Candidate Queue ({applications.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('author')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'author'
              ? 'text-[#F5F5F5] border-[#C6FF4D]'
              : 'text-[#A4A8B0] border-transparent hover:text-[#F5F5F5]'
          }`}
        >
          Role Blueprints &amp; Generator ({curricula.length})
        </button>
      </div>

      {tab === 'queue' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Split Pane Left: Candidate Queue */}
          <div className="lg:col-span-4 space-y-4">
            <div className="flex flex-wrap gap-1.5 p-1 glass-panel rounded-[8px] w-fit">
              {(['pending', 'reviewed', 'all'] as QueueFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setQueueFilter(f)}
                  className={`px-3 py-1.5 text-[11.5px] font-medium capitalize rounded-[6px] transition-colors cursor-pointer ${
                    queueFilter === f
                      ? 'bg-[#C6FF4D] text-[#08090B]'
                      : 'text-[#A4A8B0] hover:text-[#F5F5F5]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {loadingQueue ? (
              <p className="text-[13px] text-[#A4A8B0] py-6">Loading applications…</p>
            ) : filteredApps.length === 0 ? (
              <div className="glass-panel rounded-[10px] p-6 text-[13px] text-[#A4A8B0] space-y-2">
                <p className="font-semibold text-[#F5F5F5]">
                  No {queueFilter === 'all' ? '' : queueFilter} applications yet
                </p>
                <p>
                  Candidates apply from Match using verified proof-of-work credentials and private video defenses.
                </p>
              </div>
            ) : (
              <div className="glass-panel rounded-[10px] divide-y divide-white/[0.08] overflow-hidden">
                {filteredApps.map((app) => {
                  const active = selectedAppId === app.id;
                  const ownSubmission = app.applicantUid === user.uid;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => setSelectedAppId(app.id)}
                      className={`w-full text-left p-4 space-y-2 transition-colors cursor-pointer ${
                        active ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] text-[#A4A8B0]">
                          {app.receiptId}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-medium px-2 py-0.5 border rounded-full whitespace-nowrap ${statusPillClass(
                            app.status
                          )}`}
                        >
                          {statusLabel(app.status)}
                        </span>
                      </div>
                      <p className="text-[14px] font-semibold text-[#F5F5F5]">
                        {app.applicantName}
                        {ownSubmission && (
                          <span className="ml-2 font-mono text-[10px] text-amber-300">(You)</span>
                        )}
                      </p>
                      <p className="text-[12px] text-[#A4A8B0] line-clamp-1">
                        {app.opportunityTitle}
                      </p>
                      <p className="font-mono text-[11px] text-[#C6FF4D] tabular-nums">
                        {app.receiptScore}/100
                        {app.videoEvidenceId ? ' · Video' : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Split Pane Right: Evidence Dossier */}
          <div className="lg:col-span-8">
            {!selectedApp ? (
              <div className="glass-panel rounded-[12px] p-10 text-[13.5px] text-[#A4A8B0]">
                Select a candidate from the queue to inspect their verified dossier.
              </div>
            ) : dossierLoading ? (
              <div className="glass-panel rounded-[12px] p-10 font-mono text-[12px] text-[#A4A8B0]">
                Verifying ECDSA signature and reassembling video evidence…
              </div>
            ) : (
              <div className="credential-sheet rounded-[12px] p-6 sm:p-8 space-y-7">
                {/* Dossier Header */}
                <div className="pb-5 border-b border-white/[0.08] flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-[11px] text-[#A4A8B0]">
                      Candidate Dossier · {selectedApp.receiptId}
                    </p>
                    <h2 className="text-3xl font-semibold tracking-[-0.025em] text-[#F5F5F5] mt-1">
                      {selectedApp.applicantName}
                    </h2>
                    <p className="text-[13.5px] text-[#A4A8B0] mt-0.5">
                      Role: <strong className="text-[#F5F5F5]">{selectedApp.opportunityTitle}</strong>
                    </p>
                    {selectedApp.applicantNote && (
                      <p className="mt-3 text-[13px] text-[#F5F5F5]/90 p-3 bg-[#0B0D11]/85 border border-white/[0.08] rounded-[6px]">
                        &ldquo;{selectedApp.applicantNote}&rdquo;
                      </p>
                    )}
                  </div>
                  <span
                    className={`font-mono text-[11px] font-medium px-3 py-1 border rounded-full ${statusPillClass(
                      selectedApp.status
                    )}`}
                  >
                    {statusLabel(selectedApp.status)}
                  </span>
                </div>

                {/* Part 1: Cryptographic Verification */}
                <section className="space-y-3 pb-6 border-b border-white/[0.08]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
                      01 · Cryptographic Verification
                    </h3>
                    {dossierCrypto && (
                      <span
                        className={`font-mono text-[10.5px] font-semibold px-2.5 py-0.5 border rounded-full ${
                          dossierCrypto.overallValid
                            ? 'border-[#C6FF4D]/40 bg-[#C6FF4D]/12 text-[#C6FF4D]'
                            : 'border-red-400/40 bg-red-500/12 text-red-300'
                        }`}
                      >
                        {dossierCrypto.overallValid ? 'Valid Signature' : 'Tampered'}
                      </span>
                    )}
                  </div>
                  {dossierReceipt ? (
                    <div className="p-4 bg-[#0B0D11]/85 border border-white/[0.08] rounded-[8px] space-y-2 text-[12.5px]">
                      <div className="flex flex-wrap justify-between gap-2 font-mono text-[11.5px]">
                        <span className="text-[#F5F5F5]">
                          Score: <strong className="text-[#C6FF4D]">{dossierReceipt.score}/100</strong>
                          {dossierReceipt.checkType ? ` · ${dossierReceipt.checkType}` : ''}
                        </span>
                        <span className="text-[#A4A8B0]">
                          Output {dossierReceipt.scoreBreakdown.correctness}/50 · Integrity{' '}
                          {dossierReceipt.scoreBreakdown.processIntegrity}/25 · Reasoning{' '}
                          {dossierReceipt.scoreBreakdown.reasoning}/25
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-[#A4A8B0] break-all">
                        Artifact SHA-256: <span className="text-[#F5F5F5]">{dossierReceipt.codeHashSha256}</span>
                      </p>
                      {dossierReceipt.curveballHashSha256 && (
                        <p className="font-mono text-[11px] text-[#A4A8B0] break-all">
                          Defense SHA-256: <span className="text-[#F5F5F5]">{dossierReceipt.curveballHashSha256}</span>
                        </p>
                      )}
                      {dossierReceipt.rubricSummary && (
                        <p className="text-[12.5px] text-[#F5F5F5]/90 pt-1">
                          <span className="text-[#A4A8B0] mr-2">Summary:</span>
                          {dossierReceipt.rubricSummary}
                        </p>
                      )}
                      <div className="pt-1">
                        <Link
                          to={`/verify?id=${encodeURIComponent(dossierReceipt.serialNumber)}`}
                          className="text-[12px] font-medium text-[#C6FF4D] hover:underline underline-offset-4"
                        >
                          Open Standalone Verifier
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12.5px] text-red-300">
                      Credential document could not be loaded.
                    </p>
                  )}
                </section>

                {/* Part 2: Video Evidence */}
                <section className="space-y-3 pb-6 border-b border-white/[0.08]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
                      02 · Video Defense &amp; Cross-Check
                    </h3>
                    {dossierVideo && (
                      <span
                        className={`font-mono text-[10.5px] font-medium px-2.5 py-0.5 border rounded-full ${
                          dossierVideo.hashMatchesReceipt
                            ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                            : 'border-red-400/35 bg-red-500/12 text-red-300'
                        }`}
                      >
                        {dossierVideo.hashMatchesReceipt ? 'Hash Matched' : 'Hash Mismatch'}
                      </span>
                    )}
                  </div>

                  {dossierReceipt?.curveballQuestion && (
                    <div className="p-3.5 border border-[#C6FF4D]/25 bg-[#C6FF4D]/[0.05] rounded-[8px] space-y-1">
                      <p className="font-mono text-[10.5px] text-[#C6FF4D]">
                        Defense Question Asked
                      </p>
                      <p className="text-[13px] text-[#F5F5F5]">
                        {dossierReceipt.curveballQuestion}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-7 space-y-2">
                      {dossierVideo ? (
                        <>
                          <video
                            src={dossierVideo.blobUrl}
                            controls
                            className="w-full max-h-[260px] bg-black border border-white/[0.1] rounded-[6px]"
                          />
                          <p className="font-mono text-[10.5px] text-[#A4A8B0] break-all">
                            {Math.round(dossierVideo.metadata.byteLength / 1024)} KB ·{' '}
                            {dossierVideo.metadata.durationSec}s ·{' '}
                            {dossierVideo.metadata.chunkCount} chunks · SHA-256:{' '}
                            {dossierVideo.recomputedHashSha256.slice(0, 18)}…
                          </p>
                        </>
                      ) : dossierVideoError ? (
                        <div className="p-4 border border-red-400/35 bg-red-950/40 text-[12px] text-red-200 rounded-[8px]">
                          {dossierVideoError}
                        </div>
                      ) : (
                        <div className="p-5 border border-white/[0.08] bg-[#0B0D11]/85 text-[12.5px] text-[#A4A8B0] rounded-[8px]">
                          No video defense attached to this application.
                        </div>
                      )}
                    </div>

                    <div className="md:col-span-5 border border-white/[0.08] bg-[#0B0D11]/85 rounded-[8px] p-4 space-y-2">
                      <p className="text-[12px] font-semibold text-[#F5F5F5]">
                        Automated Cross-Check
                      </p>
                      <p className="text-[12.5px] leading-relaxed text-[#A4A8B0]">
                        {dossierReceipt?.apiVideoSummary ||
                          'No automated video summary recorded for this credential.'}
                      </p>
                      <p className="font-mono text-[10.5px] text-[#A4A8B0] pt-1">
                        {dossierReceipt?.videoReviewedByApi
                          ? `Alignment: ${dossierReceipt.videoAlignmentScore ?? 'N/A'}/100`
                          : 'Inactive or no video attached'}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Part 3: Process Scrubber */}
                <section className="space-y-3 pb-6 border-b border-white/[0.08]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
                      03 · Process Playback
                    </h3>
                    <span className="font-mono text-[11px] text-[#A4A8B0] tabular-nums">
                      Step {safeStep + 1}/{milestones.length} · Pastes: {dossierReceipt?.pasteEvents ?? 0}
                    </span>
                  </div>
                  <div className="border border-white/[0.08] bg-[#0B0D11]/85 rounded-[8px] p-4 space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-mono text-[11px] font-medium text-[#C6FF4D] uppercase">
                        {formatClock(currentMilestone.timestampSec)} ·{' '}
                        {currentMilestone.eventType.replace('_', ' ')}
                      </p>
                      <span className="font-mono text-[11px] text-[#F5F5F5] tabular-nums">
                        Checks: {currentMilestone.testsPassed}/{currentMilestone.totalTests}
                      </span>
                    </div>
                    <p className="text-[13px] text-[#F5F5F5]">{currentMilestone.summary}</p>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, milestones.length - 1)}
                      step={1}
                      value={safeStep}
                      onChange={(e) => setStepIndex(Number(e.target.value))}
                      className="w-full accent-[#C6FF4D] cursor-pointer"
                    />
                  </div>
                </section>

                {/* Part 4: Candidate Explanation */}
                <section className="space-y-2 pb-6 border-b border-white/[0.08]">
                  <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
                    04 · Candidate Explanation
                  </h3>
                  <p className="p-4 border border-white/[0.08] bg-[#0B0D11]/85 rounded-[8px] text-[13.5px] leading-relaxed text-[#F5F5F5]/90">
                    {selectedApp.explanationText ||
                      dossierReceipt?.explanationText ||
                      'No explanation text provided.'}
                  </p>
                </section>

                {/* Verdict Controls */}
                <section className="space-y-3">
                  <label
                    htmlFor="human-rubric-notes"
                    className="block text-[13px] font-semibold text-[#F5F5F5]"
                  >
                    Reviewer Decision &amp; Notes
                  </label>

                  {isSelfApplication && (
                    <div className="p-3 border border-red-400/35 bg-red-950/40 rounded-[6px] font-mono text-[11.5px] text-red-200">
                      Self-approval blocked: you cannot review your own submission.
                    </div>
                  )}

                  <textarea
                    id="human-rubric-notes"
                    rows={3}
                    disabled={isSelfApplication}
                    value={rubricNotes}
                    onChange={(e) => setRubricNotes(e.target.value)}
                    placeholder="Record concise feedback on reasoning clarity, defense response, and role readiness…"
                    className="w-full p-3.5 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[8px] text-[#F5F5F5] focus:outline-none focus:border-[#C6FF4D]/50 disabled:opacity-55"
                  />
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={submittingVerdict || isSelfApplication}
                      onClick={() => void handleVerdict('approved')}
                      className="px-4 py-2 text-[12px] font-semibold bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 rounded-[6px] hover:bg-emerald-500/30 cursor-pointer disabled:opacity-40"
                    >
                      Approve Candidate
                    </button>
                    <button
                      type="button"
                      disabled={submittingVerdict || isSelfApplication}
                      onClick={() => void handleVerdict('revision_requested')}
                      className="px-4 py-2 text-[12px] font-semibold border border-amber-400/45 bg-amber-500/15 text-amber-200 rounded-[6px] hover:bg-amber-500/25 cursor-pointer disabled:opacity-40"
                    >
                      Request Revision
                    </button>
                    <button
                      type="button"
                      disabled={submittingVerdict || isSelfApplication}
                      onClick={() => void handleVerdict('rejected')}
                      className="px-4 py-2 text-[12px] font-semibold border border-red-400/45 bg-red-500/15 text-red-200 rounded-[6px] hover:bg-red-500/25 cursor-pointer disabled:opacity-40"
                    >
                      Reject
                    </button>
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* TAB 2: Role Blueprints & Generator */
        <div className="space-y-8">
          <div className="glass-panel rounded-[12px] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-[12px] font-medium text-[#C6FF4D]">
                Multi-Domain Catalog
              </p>
              <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#F5F5F5]">
                Initialize Flagship Catalog
              </h2>
              <p className="text-[13px] text-[#A4A8B0]">
                {curricula.length} active blueprints · {opportunities.length} opportunities. Safely initializes Technology, Biology, Commerce, and Arts without overwriting existing records.
              </p>
            </div>
            <button
              type="button"
              disabled={initializing}
              onClick={() => void handleInitFlagship()}
              className="px-5 py-2.5 text-[12.5px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[8px] hover:bg-[#B6F039] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {initializing ? 'Initializing…' : 'Initialize Catalog'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
            <div className="space-y-5">
              <form
                onSubmit={(e) => void handleGenerateRole(e)}
                className="glass-panel rounded-[12px] p-6 space-y-4"
              >
                <div className="border-b border-white/[0.08] pb-3">
                  <p className="text-[11px] font-medium text-[#C6FF4D]">
                    Blueprint Builder
                  </p>
                  <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#F5F5F5] mt-0.5">
                    Generate Custom Role
                  </h2>
                </div>

                <div className="space-y-1">
                  <label htmlFor="gen-role-title" className="text-[12px] text-[#A4A8B0]">
                    Role Title
                  </label>
                  <input
                    id="gen-role-title"
                    required
                    value={genRoleTitle}
                    onChange={(e) => setGenRoleTitle(e.target.value)}
                    placeholder="e.g. Clinical Data Analyst, Product Designer"
                    className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="gen-domain" className="text-[12px] text-[#A4A8B0]">
                      Track
                    </label>
                    <select
                      id="gen-domain"
                      value={genDomain}
                      onChange={(e) => handleGenDomainChange(e.target.value as SkillDomain)}
                      className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                    >
                      {SKILL_DOMAINS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="gen-check-type" className="text-[12px] text-[#A4A8B0]">
                      Verification Mode
                    </label>
                    <select
                      id="gen-check-type"
                      value={genCheckType}
                      onChange={(e) => setGenCheckType(e.target.value as CheckType)}
                      className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                    >
                      <option value="code_and_video">Code &amp; Video Defense</option>
                      <option value="case_and_video">Case Brief &amp; Video Defense</option>
                    </select>
                  </div>
                </div>

                {genError && (
                  <div className="p-3 border border-red-400/35 bg-red-950/40 rounded-[6px] text-[12px] text-red-200">
                    {genError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={generatingRole}
                  className="w-full py-2.5 text-[12.5px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[8px] hover:bg-[#B6F039] cursor-pointer disabled:opacity-50"
                >
                  {generatingRole ? 'Generating Blueprint…' : 'Generate Role Blueprint'}
                </button>
              </form>

              {generatedPreview && (
                <div className="glass-panel rounded-[12px] p-5 space-y-4 border border-emerald-400/30">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/[0.08] pb-2.5">
                    <div>
                      <p className="text-[11px] font-medium text-emerald-300">
                        Ready in Workspace · {generatedPreview.domain}
                      </p>
                      <h3 className="text-xl font-semibold text-[#F5F5F5]">
                        {generatedPreview.title}
                      </h3>
                    </div>
                    <Link
                      to={`/workspace?domain=${encodeURIComponent(generatedPreview.domain)}`}
                      className="text-[12px] font-medium text-[#C6FF4D] hover:underline"
                    >
                      Open in Workspace
                    </Link>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[#A4A8B0]">
                    {generatedPreview.taskBrief}
                  </p>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => void handleCreateOpportunity(e)}
              className="glass-panel rounded-[12px] p-6 space-y-4 h-fit"
            >
              <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#F5F5F5] border-b border-white/[0.08] pb-3">
                Publish Opportunity
              </h2>
              <div className="space-y-1">
                <label className="text-[12px] text-[#A4A8B0]">Role Title</label>
                <input
                  required
                  value={opTitle}
                  onChange={(e) => setOpTitle(e.target.value)}
                  placeholder="Bioinformatics Data Fellow"
                  className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[12px] text-[#A4A8B0]">Organization</label>
                  <input
                    required
                    value={opOrg}
                    onChange={(e) => setOpOrg(e.target.value)}
                    placeholder="Genomics Lab"
                    className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] text-[#A4A8B0]">Category</label>
                  <select
                    value={opType}
                    onChange={(e) => setOpType(e.target.value)}
                    className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                  >
                    <option value="Paid Campus Lab Assistant">Paid Lab Assistant</option>
                    <option value="Campus Engineering Club">Engineering Collective</option>
                    <option value="Verified Peer Tutor">Verified Peer Tutor</option>
                    <option value="Community Tech Clinic">Technical Clinic</option>
                    <option value="Hackathon Team">Project Sprint Team</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[12px] text-[#A4A8B0]">Track</label>
                  <select
                    value={opTrack}
                    onChange={(e) => {
                      const next = e.target.value as SkillDomain;
                      setOpTrack(next);
                      setOpDomain(next);
                    }}
                    className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                  >
                    {SKILL_DOMAINS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] text-[#A4A8B0]">Domain</label>
                  <input
                    required
                    value={opDomain}
                    onChange={(e) => setOpDomain(e.target.value)}
                    className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] text-[#A4A8B0]">Min Score</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={opMinScore}
                    onChange={(e) => setOpMinScore(Number(e.target.value))}
                    className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[12px] text-[#A4A8B0]">Compensation</label>
                  <input
                    required
                    value={opStipend}
                    onChange={(e) => setOpStipend(e.target.value)}
                    placeholder="$20/hr · 8 hrs/wk"
                    className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[12px] text-[#A4A8B0]">Location</label>
                  <input
                    required
                    value={opLocation}
                    onChange={(e) => setOpLocation(e.target.value)}
                    className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[12px] text-[#A4A8B0]">Description</label>
                <textarea
                  required
                  rows={3}
                  value={opDescription}
                  onChange={(e) => setOpDescription(e.target.value)}
                  placeholder="Describe team scope, expectations, and qualification criteria…"
                  className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
                />
              </div>
              <button
                type="submit"
                disabled={creatingOpp}
                className="w-full py-2.5 text-[12.5px] font-semibold border border-white/[0.16] bg-[#0B0D11] text-[#F5F5F5] rounded-[8px] hover:border-[#C6FF4D]/55 cursor-pointer disabled:opacity-50"
              >
                {creatingOpp ? 'Publishing…' : 'Publish Opportunity'}
              </button>
            </form>
          </div>

          <section className="space-y-3">
            <h2 className="text-[13px] font-semibold text-[#F5F5F5]">
              Active Role Blueprints ({curricula.length})
            </h2>
            <div className="glass-panel rounded-[12px] divide-y divide-white/[0.08] overflow-hidden">
              {curricula.map((c) => (
                <div
                  key={c.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                >
                  <div>
                    <p className="font-mono text-[11px] text-[#A4A8B0]">
                      {c.domain} · {c.checkType === 'code_and_video' ? 'Code' : 'Case'} · {c.difficulty} · {c.estimatedMinutes}m
                    </p>
                    <p className="text-[15px] font-medium text-[#F5F5F5] mt-0.5">{c.title}</p>
                    <p className="text-[12.5px] text-[#A4A8B0]">{c.roleTitle}</p>
                  </div>
                  <Link
                    to={`/workspace?domain=${encodeURIComponent(c.domain)}`}
                    className="text-[12px] font-medium text-[#C6FF4D] hover:underline whitespace-nowrap shrink-0"
                  >
                    Open Check
                  </Link>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
