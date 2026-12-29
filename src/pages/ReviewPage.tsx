import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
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

function statusBadgeStyle(status: ApplicationStatus) {
  if (status === 'approved') return 'border-[#1F513B] bg-[#EFF4F1] text-[#1F513B]';
  if (status === 'revision_requested') return 'border-[#9A6B16] bg-[#FAF4E8] text-[#7A520D]';
  if (status === 'rejected') return 'border-[#C83E2B] bg-[#FBECE9] text-[#7E2317]';
  return 'border-[#181817] bg-[#ECE8DF] text-[#181817]';
}

function statusLabel(status: ApplicationStatus) {
  if (status === 'approved') return 'APPROVED';
  if (status === 'revision_requested') return 'REVISION REQUESTED';
  if (status === 'rejected') return 'REJECTED';
  return 'PENDING HUMAN REVIEW';
}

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

  // Invite gate state
  const [inviteCode, setInviteCode] = useState('');
  const [claimingAccess, setClaimingAccess] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [tab, setTab] = useState<DeskTab>('queue');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('pending');
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Selected dossier state
  const [selectedAppId, setSelectedAppId] = useState<string>('');
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierReceipt, setDossierReceipt] = useState<SkillReceipt | null>(null);
  const [dossierCrypto, setDossierCrypto] = useState<ReceiptVerificationSteps | null>(null);
  const [dossierVideo, setDossierVideo] = useState<LoadedEvidenceVideo | null>(null);
  const [dossierVideoError, setDossierVideoError] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [rubricNotes, setRubricNotes] = useState('');
  const [submittingVerdict, setSubmittingVerdict] = useState(false);

  // Flagship catalog initializer
  const [initializing, setInitializing] = useState(false);

  // AI Custom Role Generator form state
  const [genRoleTitle, setGenRoleTitle] = useState('');
  const [genDomain, setGenDomain] = useState<SkillDomain>('Technology');
  const [genCheckType, setGenCheckType] = useState<CheckType>('code_and_video');
  const [generatingRole, setGeneratingRole] = useState(false);
  const [generatedPreview, setGeneratedPreview] = useState<Curriculum | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  // Custom Opportunity form state
  const [opTitle, setOpTitle] = useState('');
  const [opOrg, setOpOrg] = useState('');
  const [opType, setOpType] = useState('Hackathon Team');
  const [opTrack, setOpTrack] = useState<SkillDomain>('Technology');
  const [opDomain, setOpDomain] = useState('Technology');
  const [opMinScore, setOpMinScore] = useState(75);
  const [opStipend, setOpStipend] = useState('');
  const [opLocation, setOpLocation] = useState('Hybrid · Campus');
  const [opDescription, setOpDescription] = useState('');
  const [creatingOpp, setCreatingOpp] = useState(false);

  const hasCustomClaim = tokenClaimRole === 'reviewer';

  const loadQueue = useCallback(async () => {
    if (!user || !isReviewerVerified) {
      setApplications([]);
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
          'Firestore denied queue read because this Firebase Auth token does not carry the persistent role="reviewer" custom claim. You can still generate and preview custom role blueprints in Tab 2.'
        );
      } else {
        setQueueError(
          err instanceof Error ? err.message : 'Could not fetch applications from Cloud Firestore.'
        );
      }
    } finally {
      setLoadingQueue(false);
    }
  }, [user, isReviewerVerified, selectedAppId, hasCustomClaim]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  // Keep checkType aligned sensibly when domain changes in generator
  const handleGenDomainChange = (next: SkillDomain) => {
    setGenDomain(next);
    setGenCheckType(next === 'Technology' || next === 'Biology' ? 'code_and_video' : 'case_and_video');
  };

  const handleClaimReviewer = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = inviteCode.trim();
    if (!cleaned) {
      setInviteError('Enter the recruiter or judge invite code.');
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
          : 'Recruiter / Judge invite code verified for this session.'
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

  // Load 4-part evidence dossier whenever selected application changes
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
        `Initialized ${res.curriculaCreated} flagship curriculum blueprint(s) and ${res.opportunitiesCreated} opportunity role(s) in Cloud Firestore.`
      );
    } catch (err) {
      if (isPermissionDeniedError(err) && !hasCustomClaim) {
        setQueueError(
          'Firestore blocked writing to curricula/communityOpportunities because this account lacks the persistent role="reviewer" custom claim. The 4 flagship blueprints remain available locally in /workspace.'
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

      // Persist to Firestore when custom claim permits; otherwise add to live session catalog
      try {
        await createCurriculum(user.uid, generated);
        await refreshCatalogs();
        setNotice(
          `Generated and saved "${generated.title}" (${generated.domain}) to Cloud Firestore.`
        );
      } catch (saveErr) {
        addSessionCurriculum(generated);
        if (isPermissionDeniedError(saveErr) && !hasCustomClaim) {
          setNotice(
            `Generated "${generated.title}" for live preview in /workspace. Persistent Firestore writes require the role="reviewer" Firebase custom claim.`
          );
        } else {
          setNotice(
            `Generated "${generated.title}" for this session. Firestore save note: ${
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
      setNotice(`Created campus opportunity "${opTitle}" (${id}) in Cloud Firestore.`);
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
        summary: 'No detailed milestones captured on this receipt.',
      },
    ];
  }, [dossierReceipt]);

  const safeStep = Math.min(stepIndex, milestones.length - 1);
  const currentMilestone = milestones[safeStep];

  if (!user) {
    return (
      <div className="max-w-[960px] mx-auto px-5 sm:px-8 py-16">
        <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-10 space-y-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#C83E2B]">
            Authenticated Reviewer Desk
          </p>
          <h1 className="font-display text-4xl text-[#181817]">Human Review &amp; Role Studio</h1>
          <p className="text-[14.5px] text-[#5C5852] max-w-[60ch]">
            Sign in with Google first, then verify your recruiter or judge invite code to review incoming Stackable Proof-of-Work dossiers or generate custom role blueprints.
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="px-5 py-2.5 text-[13px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  if (!isReviewerVerified) {
    return (
      <div className="max-w-[760px] mx-auto px-5 sm:px-8 py-16">
        <div className="border border-[#181817] bg-[#FBFAF6] rounded-[3px] p-8 sm:p-10 space-y-6">
          <div className="space-y-2 pb-5 border-b border-[#D6D1C7]">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#C83E2B]">
              Verified Access Gate · Signed In as Student
            </p>
            <h1 className="font-display text-4xl text-[#181817]">Recruiter / Judge Access</h1>
            <p className="text-[14px] leading-relaxed text-[#5C5852] max-w-[60ch]">
              Open role-switching is disabled. Enter the server-verified invite code configured in{' '}
              <code className="font-mono text-[12px] text-[#181817]">REVIEWER_INVITE_CODE</code> to unlock the Reviewer Desk and AI Custom Role Generator.
            </p>
          </div>

          <form onSubmit={(e) => void handleClaimReviewer(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="reviewer-invite-code"
                className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]"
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
                placeholder="Enter recruiter or judge invite code"
                className="w-full px-3.5 py-2.5 text-[14px] font-mono bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] text-[#181817] focus:outline-none focus:border-[#181817]"
              />
            </div>

            {inviteError && (
              <div className="p-3.5 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] text-[12.5px] text-[#7E2317]">
                {inviteError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={claimingAccess}
                className="px-5 py-2.5 text-[13px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] cursor-pointer disabled:opacity-50"
              >
                {claimingAccess ? 'Verifying Invite Code…' : 'Unlock Reviewer Desk'}
              </button>
              <Link
                to="/workspace"
                className="px-4 py-2.5 text-[13px] font-medium border border-[#D6D1C7] text-[#181817] rounded-[2px] hover:border-[#181817]"
              >
                Back to Workspace
              </Link>
            </div>
          </form>

          <p className="font-mono text-[11px] text-[#5C5852] pt-3 border-t border-[#D6D1C7]">
            Security note: Invite codes are checked strictly server-side with timing-safe comparison. Firestore rules separately enforce{' '}
            <code className="text-[#181817]">role == &quot;reviewer&quot;</code> custom claims and block self-approval.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12 space-y-6">
      {/* Header */}
      <div className="pb-6 border-b border-[#D6D1C7] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
            Human-in-the-Loop Verification · Anti-Self-Approval Active
          </p>
          <h1 className="font-display text-4xl text-[#181817] mt-1.5">Reviewer Desk</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-end">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] px-2.5 py-1.5 border border-[#1F513B] bg-[#EFF4F1] text-[#1F513B] rounded-[2px]">
            {hasCustomClaim ? 'CLAIM: REVIEWER' : 'SESSION PASS ACTIVE'}
          </span>
          {!hasCustomClaim && (
            <button
              type="button"
              onClick={clearReviewerPass}
              className="px-3 py-1.5 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#5C5852] rounded-[2px] hover:border-[#181817] hover:text-[#181817] cursor-pointer"
            >
              Lock Desk
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="px-3.5 py-1.5 text-[12px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] cursor-pointer"
          >
            Refresh Queue
          </button>
        </div>
      </div>

      {/* Starter Tier custom claims transparency banner */}
      {!hasCustomClaim && reviewerClaimsNote && (
        <div className="p-3.5 border border-[#D6D1C7] bg-[#ECE8DF] rounded-[2px] text-[12.5px] text-[#181817]">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#5C5852] mr-2">
            Auth Note:
          </span>
          {reviewerClaimsNote}
        </div>
      )}

      {/* Inline Feedback Banners */}
      {notice && (
        <div className="p-3.5 border border-[#1F513B] bg-[#EFF4F1] rounded-[2px] text-[12.5px] text-[#1F513B] flex items-center justify-between gap-4">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-mono text-[11px] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      {queueError && (
        <div className="p-3.5 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] text-[12.5px] text-[#7E2317] flex items-center justify-between gap-4">
          <span>{queueError}</span>
          <button
            type="button"
            onClick={() => setQueueError(null)}
            className="font-mono text-[11px] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Primary Desk Tabs */}
      <div className="border-b border-[#D6D1C7] flex flex-wrap gap-7 text-[13px] font-medium">
        <button
          type="button"
          onClick={() => setTab('queue')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'queue'
              ? 'text-[#181817] border-[#C83E2B]'
              : 'text-[#5C5852] border-transparent hover:text-[#181817]'
          }`}
        >
          Review Queue ({applications.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('author')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'author'
              ? 'text-[#181817] border-[#C83E2B]'
              : 'text-[#5C5852] border-transparent hover:text-[#181817]'
          }`}
        >
          Curriculum &amp; AI Role Generator ({curricula.length})
        </button>
      </div>

      {tab === 'queue' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Rail: Incoming Applications */}
          <div className="lg:col-span-4 space-y-4">
            <div className="flex flex-wrap gap-2">
              {(['pending', 'reviewed', 'all'] as QueueFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setQueueFilter(f)}
                  className={`px-3 py-1.5 font-mono text-[11px] uppercase border rounded-[2px] cursor-pointer ${
                    queueFilter === f
                      ? 'bg-[#181817] text-[#F6F4EF] border-[#181817]'
                      : 'border-[#D6D1C7] text-[#5C5852] hover:text-[#181817]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {loadingQueue ? (
              <p className="text-[13px] text-[#5C5852] py-6">Loading incoming applications…</p>
            ) : filteredApps.length === 0 ? (
              <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-6 text-[13px] text-[#5C5852] space-y-2">
                <p className="font-medium text-[#181817]">
                  No {queueFilter === 'all' ? '' : queueFilter} applications yet.
                </p>
                <p>
                  Candidates apply from Campus Match using their verified Stackable Proof-of-Work Transcripts and defense videos.
                </p>
              </div>
            ) : (
              <div className="border border-[#D6D1C7] rounded-[3px] divide-y divide-[#D6D1C7] bg-[#FBFAF6]">
                {filteredApps.map((app) => {
                  const active = selectedAppId === app.id;
                  const ownSubmission = app.applicantUid === user.uid;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => setSelectedAppId(app.id)}
                      className={`w-full text-left p-4 space-y-1.5 transition-colors cursor-pointer ${
                        active ? 'bg-[#ECE8DF]' : 'hover:bg-[#ECE8DF]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-semibold tracking-[0.08em] uppercase text-[#5C5852]">
                          {app.receiptId}
                        </span>
                        <span
                          className={`font-mono text-[9.5px] font-semibold px-1.5 py-0.5 border rounded-[2px] ${statusBadgeStyle(
                            app.status
                          )}`}
                        >
                          {statusLabel(app.status)}
                        </span>
                      </div>
                      <p className="text-[14px] font-medium text-[#181817]">
                        {app.applicantName}
                        {ownSubmission && (
                          <span className="ml-2 font-mono text-[9.5px] uppercase text-[#C83E2B]">
                            (You)
                          </span>
                        )}
                      </p>
                      <p className="text-[12px] text-[#5C5852] line-clamp-1">
                        {app.opportunityTitle}
                      </p>
                      <p className="font-mono text-[11px] text-[#181817] tabular-nums">
                        Score: {app.receiptScore}/100{' '}
                        {app.videoEvidenceId ? '· Video Attached' : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Main Pane: 4-Part Human Evidence Dossier */}
          <div className="lg:col-span-8">
            {!selectedApp ? (
              <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-10 text-[13.5px] text-[#5C5852]">
                Select an incoming application from the queue to inspect its 4-part Human Evidence Dossier.
              </div>
            ) : dossierLoading ? (
              <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-10 font-mono text-[12px] text-[#5C5852]">
                Verifying cryptographic receipt and reassembling video evidence chunks…
              </div>
            ) : (
              <div className="border border-[#181817] bg-[#FBFAF6] rounded-[3px] p-6 sm:p-8 space-y-7">
                {/* Dossier Header */}
                <div className="pb-5 border-b border-[#D6D1C7] flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#5C5852]">
                      4-Part Human Evidence Dossier · {selectedApp.receiptId}
                    </p>
                    <h2 className="font-display text-3xl text-[#181817] mt-1">
                      {selectedApp.applicantName}
                    </h2>
                    <p className="text-[13.5px] text-[#5C5852] mt-0.5">
                      Applying for{' '}
                      <strong className="text-[#181817]">{selectedApp.opportunityTitle}</strong>
                    </p>
                    {selectedApp.applicantNote && (
                      <p className="mt-2.5 text-[13px] italic text-[#181817] border-l-2 border-[#D6D1C7] pl-3">
                        &ldquo;{selectedApp.applicantNote}&rdquo;
                      </p>
                    )}
                  </div>
                  <span
                    className={`font-mono text-[10.5px] font-semibold px-2.5 py-1 border rounded-[2px] ${statusBadgeStyle(
                      selectedApp.status
                    )}`}
                  >
                    {statusLabel(selectedApp.status)}
                  </span>
                </div>

                {/* Part 1: Cryptographic Receipt Verification */}
                <section className="space-y-2.5 pb-6 border-b border-[#D6D1C7]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5C5852]">
                      01 · Cryptographic Receipt Verification
                    </h3>
                    {dossierCrypto && (
                      <span
                        className={`font-mono text-[11px] font-semibold px-2.5 py-1 border rounded-[2px] ${
                          dossierCrypto.overallValid
                            ? 'border-[#1F513B] bg-[#EFF4F1] text-[#1F513B]'
                            : 'border-[#C83E2B] bg-[#FBECE9] text-[#C83E2B]'
                        }`}
                      >
                        {dossierCrypto.overallValid ? 'CRYPTOGRAPHICALLY VALID' : 'TAMPERED'}
                      </span>
                    )}
                  </div>
                  {dossierReceipt ? (
                    <div className="p-4 bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] space-y-2 text-[12.5px]">
                      <div className="flex flex-wrap justify-between gap-2 font-mono text-[11.5px]">
                        <span>
                          Score: <strong>{dossierReceipt.score}/100</strong>
                          {dossierReceipt.checkType ? ` · ${dossierReceipt.checkType}` : ''}
                        </span>
                        <span>
                          Output {dossierReceipt.scoreBreakdown.correctness}/50 · Integrity{' '}
                          {dossierReceipt.scoreBreakdown.processIntegrity}/25 · Reasoning{' '}
                          {dossierReceipt.scoreBreakdown.reasoning}/25
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-[#5C5852] break-all">
                        Artifact SHA-256: {dossierReceipt.codeHashSha256}
                      </p>
                      {dossierReceipt.curveballHashSha256 && (
                        <p className="font-mono text-[11px] text-[#5C5852] break-all">
                          Curveball SHA-256: {dossierReceipt.curveballHashSha256}
                        </p>
                      )}
                      {dossierReceipt.rubricSummary && (
                        <p className="text-[12.5px] text-[#181817] pt-1">
                          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#5C5852] mr-2">
                            Rubric Summary:
                          </span>
                          {dossierReceipt.rubricSummary}
                        </p>
                      )}
                      <div className="pt-1 flex gap-4 text-[12px]">
                        <Link
                          to={`/verify?id=${encodeURIComponent(dossierReceipt.serialNumber)}`}
                          className="text-[#1F513B] underline underline-offset-4"
                        >
                          Open Standalone Verifier →
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[12.5px] text-[#C83E2B]">
                      Receipt document could not be loaded.
                    </p>
                  )}
                </section>

                {/* Part 2: Defense Video Evidence + Curveball Prompt + Gemini Summary */}
                <section className="space-y-3 pb-6 border-b border-[#D6D1C7]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5C5852]">
                      02 · Defense Video Evidence &amp; API Cross-Check
                    </h3>
                    {dossierVideo && (
                      <span
                        className={`font-mono text-[10.5px] font-semibold px-2.5 py-1 border rounded-[2px] ${
                          dossierVideo.hashMatchesReceipt
                            ? 'border-[#1F513B] bg-[#EFF4F1] text-[#1F513B]'
                            : 'border-[#C83E2B] bg-[#FBECE9] text-[#C83E2B]'
                        }`}
                      >
                        {dossierVideo.hashMatchesReceipt
                          ? 'VIDEO HASH MATCHED RECEIPT'
                          : 'VIDEO HASH MISMATCH'}
                      </span>
                    )}
                  </div>

                  {dossierReceipt?.curveballQuestion && (
                    <div className="p-3.5 border border-[#C83E2B]/40 bg-[#FBECE9]/40 rounded-[2px] space-y-1">
                      <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#C83E2B]">
                        Defense Curveball Question Asked
                      </p>
                      <p className="text-[13px] text-[#181817]">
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
                            className="w-full max-h-[260px] bg-[#181817] border border-[#D6D1C7] rounded-[2px]"
                          />
                          <p className="font-mono text-[10.5px] text-[#5C5852] break-all">
                            {Math.round(dossierVideo.metadata.byteLength / 1024)} KB ·{' '}
                            {dossierVideo.metadata.durationSec}s ·{' '}
                            {dossierVideo.metadata.chunkCount} Firestore chunks · SHA-256:{' '}
                            {dossierVideo.recomputedHashSha256.slice(0, 18)}…
                          </p>
                        </>
                      ) : dossierVideoError ? (
                        <div className="p-4 border border-[#C83E2B] bg-[#FBECE9] text-[12px] text-[#7E2317] rounded-[2px]">
                          {dossierVideoError}
                        </div>
                      ) : (
                        <div className="p-5 border border-[#D6D1C7] bg-[#FAF8F3] text-[12.5px] text-[#5C5852] rounded-[2px]">
                          No video defense was attached to this application.
                        </div>
                      )}
                    </div>

                    <div className="md:col-span-5 border border-[#D6D1C7] bg-[#ECE8DF]/65 rounded-[2px] p-4 space-y-2">
                      <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#181817]">
                        Gemini API Video Cross-Check
                      </p>
                      <p className="text-[12.5px] leading-relaxed text-[#181817]">
                        {dossierReceipt?.apiVideoSummary ||
                          'No automated video summary recorded for this receipt.'}
                      </p>
                      <p className="font-mono text-[10.5px] text-[#5C5852] pt-1">
                        {dossierReceipt?.videoReviewedByApi
                          ? `Reviewed by API · Alignment: ${
                              dossierReceipt.videoAlignmentScore ?? 'N/A'
                            }/100`
                          : 'API cross-check inactive or no video provided'}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Part 3: Process Playback Scrubber */}
                <section className="space-y-3 pb-6 border-b border-[#D6D1C7]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5C5852]">
                      03 · Process Playback Scrubber
                    </h3>
                    <span className="font-mono text-[11px] text-[#5C5852] tabular-nums">
                      Step {safeStep + 1}/{milestones.length} · Pastes:{' '}
                      {dossierReceipt?.pasteEvents ?? 0}
                    </span>
                  </div>
                  <div className="border border-[#D6D1C7] bg-[#FAF8F3] rounded-[2px] p-4 space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-mono text-[11px] font-semibold text-[#C83E2B] uppercase">
                        {formatClock(currentMilestone.timestampSec)} ·{' '}
                        {currentMilestone.eventType.replace('_', ' ')}
                      </p>
                      <span className="font-mono text-[11px] text-[#181817] tabular-nums">
                        Checks: {currentMilestone.testsPassed}/{currentMilestone.totalTests}
                      </span>
                    </div>
                    <p className="text-[13.5px] text-[#181817]">{currentMilestone.summary}</p>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, milestones.length - 1)}
                      step={1}
                      value={safeStep}
                      onChange={(e) => setStepIndex(Number(e.target.value))}
                      className="w-full accent-[#C83E2B] cursor-pointer"
                    />
                  </div>
                </section>

                {/* Part 4: Candidate Reasoning Summary */}
                <section className="space-y-2 pb-6 border-b border-[#D6D1C7]">
                  <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5C5852]">
                    04 · Candidate Explanation (Full Submission Remains Private)
                  </h3>
                  <p className="p-4 border border-[#D6D1C7] bg-[#FAF8F3] rounded-[2px] text-[13.5px] leading-relaxed text-[#181817]">
                    {selectedApp.explanationText ||
                      dossierReceipt?.explanationText ||
                      'No explanation text provided.'}
                  </p>
                </section>

                {/* Human Verdict Panel */}
                <section className="space-y-3">
                  <label
                    htmlFor="human-rubric-notes"
                    className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#181817]"
                  >
                    Human Reviewer Verdict &amp; Written Feedback
                  </label>

                  {isSelfApplication && (
                    <div className="p-3 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] font-mono text-[11.5px] text-[#7E2317]">
                      Self-approval blocked: you cannot review your own submission. Enforced in both UI and Firestore security rules.
                    </div>
                  )}

                  <textarea
                    id="human-rubric-notes"
                    rows={3}
                    disabled={isSelfApplication}
                    value={rubricNotes}
                    onChange={(e) => setRubricNotes(e.target.value)}
                    placeholder="Write concise feedback on reasoning clarity, defense answers, and role readiness…"
                    className="w-full p-3.5 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] text-[#181817] disabled:opacity-60"
                  />
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={submittingVerdict || isSelfApplication}
                      onClick={() => void handleVerdict('approved')}
                      className="px-4 py-2 text-[12px] font-medium bg-[#1F513B] text-[#F6F4EF] rounded-[2px] hover:bg-[#173E2D] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Approve Candidate
                    </button>
                    <button
                      type="button"
                      disabled={submittingVerdict || isSelfApplication}
                      onClick={() => void handleVerdict('revision_requested')}
                      className="px-4 py-2 text-[12px] font-medium border border-[#9A6B16] bg-[#FAF4E8] text-[#7A520D] rounded-[2px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      Request Revision
                    </button>
                    <button
                      type="button"
                      disabled={submittingVerdict || isSelfApplication}
                      onClick={() => void handleVerdict('rejected')}
                      className="px-4 py-2 text-[12px] font-medium border border-[#C83E2B] bg-[#FBECE9] text-[#7E2317] rounded-[2px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
        /* TAB 2: Multi-Domain Curriculum & AI Custom Role Generator */
        <div className="space-y-10">
          {/* Flagship Catalog Initializer */}
          <div className="border border-[#181817] bg-[#ECE8DF] rounded-[3px] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#C83E2B]">
                Multi-Domain Firestore Catalog
              </p>
              <h2 className="font-display text-2xl text-[#181817]">
                Initialize Flagship Catalog (4 Domains + 4 Roles)
              </h2>
              <p className="text-[13px] text-[#5C5852]">
                Active blueprints: {curricula.length} · Opportunities: {opportunities.length}. Seeds Technology, Biology, Commerce, and Arts tracks safely without overwriting existing records.
              </p>
            </div>
            <button
              type="button"
              disabled={initializing}
              onClick={() => void handleInitFlagship()}
              className="px-5 py-2.5 text-[12.5px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2F2E2C] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {initializing
                ? 'Initializing…'
                : 'Initialize Flagship Multi-Domain Catalog'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-start">
            {/* AI Custom Role Generator Form */}
            <div className="space-y-5">
              <form
                onSubmit={(e) => void handleGenerateRole(e)}
                className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-6 space-y-4"
              >
                <div className="border-b border-[#D6D1C7] pb-3">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#C83E2B]">
                    Gemini-Powered Blueprint Builder
                  </p>
                  <h2 className="font-display text-2xl text-[#181817] mt-0.5">
                    Generate Custom Role
                  </h2>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="gen-role-title"
                    className="font-mono text-[10.5px] uppercase text-[#5C5852]"
                  >
                    Role Title
                  </label>
                  <input
                    id="gen-role-title"
                    required
                    value={genRoleTitle}
                    onChange={(e) => setGenRoleTitle(e.target.value)}
                    placeholder="e.g. Clinical Data Analyst, People Ops Associate, Accessibility Designer"
                    className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] text-[#181817]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="gen-domain"
                      className="font-mono text-[10.5px] uppercase text-[#5C5852]"
                    >
                      Domain Track
                    </label>
                    <select
                      id="gen-domain"
                      value={genDomain}
                      onChange={(e) => handleGenDomainChange(e.target.value as SkillDomain)}
                      className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] text-[#181817]"
                    >
                      {SKILL_DOMAINS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="gen-check-type"
                      className="font-mono text-[10.5px] uppercase text-[#5C5852]"
                    >
                      Verification Mode
                    </label>
                    <select
                      id="gen-check-type"
                      value={genCheckType}
                      onChange={(e) => setGenCheckType(e.target.value as CheckType)}
                      className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] text-[#181817]"
                    >
                      <option value="code_and_video">Code + Video Defense</option>
                      <option value="case_and_video">Case Brief + Video Defense</option>
                    </select>
                  </div>
                </div>

                {genError && (
                  <div className="p-3 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] text-[12px] text-[#7E2317]">
                    {genError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={generatingRole}
                  className="w-full py-2.5 text-[12.5px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] hover:bg-[#AD3423] cursor-pointer disabled:opacity-50"
                >
                  {generatingRole
                    ? 'Generating 3-Step Roadmap, Task & Rubric…'
                    : 'Generate Custom Role Blueprint'}
                </button>
              </form>

              {/* Generated Blueprint Preview */}
              {generatedPreview && (
                <div className="border border-[#1F513B] bg-[#EFF4F1]/45 rounded-[3px] p-5 space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1F513B]/30 pb-2.5">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#1F513B]">
                        Ready in Workspace · {generatedPreview.domain}
                      </p>
                      <h3 className="font-display text-2xl text-[#181817]">
                        {generatedPreview.title}
                      </h3>
                    </div>
                    <Link
                      to={`/workspace?domain=${encodeURIComponent(generatedPreview.domain)}`}
                      className="font-mono text-[11px] uppercase text-[#1F513B] underline"
                    >
                      Open in Workspace →
                    </Link>
                  </div>

                  <p className="text-[13px] leading-relaxed text-[#181817]">
                    {generatedPreview.taskBrief}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {generatedPreview.roadmap.map((step) => (
                      <div
                        key={step.stage}
                        className="p-3 bg-[#FBFAF6] border border-[#D6D1C7] rounded-[2px] space-y-1"
                      >
                        <p className="font-mono text-[9.5px] uppercase text-[#C83E2B]">
                          {step.stage} · {step.estimatedHours}h
                        </p>
                        <p className="text-[12.5px] font-medium text-[#181817]">{step.title}</p>
                        <p className="text-[11.5px] text-[#5C5852]">{step.outcome}</p>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#5C5852]">
                      4-Point Rubric
                    </p>
                    <ul className="divide-y divide-[#D6D1C7] border border-[#D6D1C7] bg-[#FBFAF6] rounded-[2px]">
                      {generatedPreview.rubric.map((r) => (
                        <li
                          key={r.criterion}
                          className="px-3 py-2 flex items-baseline justify-between gap-3 text-[12px]"
                        >
                          <div>
                            <strong className="text-[#181817]">{r.criterion}</strong>{' '}
                            <span className="text-[#5C5852]">— {r.guidance}</span>
                          </div>
                          <span className="font-mono text-[11px] text-[#1F513B] shrink-0 tabular-nums">
                            {r.maxPoints} pts
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* Create Custom Opportunity Form */}
            <form
              onSubmit={(e) => void handleCreateOpportunity(e)}
              className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-6 space-y-4 h-fit"
            >
              <h2 className="font-display text-2xl text-[#181817] border-b border-[#D6D1C7] pb-3">
                Create Campus Opportunity
              </h2>
              <div className="space-y-1">
                <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                  Role Title
                </label>
                <input
                  required
                  value={opTitle}
                  onChange={(e) => setOpTitle(e.target.value)}
                  placeholder="Bioinformatics Data Fellow — Campus Lab"
                  className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                    Organization
                  </label>
                  <input
                    required
                    value={opOrg}
                    onChange={(e) => setOpOrg(e.target.value)}
                    placeholder="Genomics Lab"
                    className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                    Type
                  </label>
                  <select
                    value={opType}
                    onChange={(e) => setOpType(e.target.value)}
                    className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                  >
                    <option>Hackathon Team</option>
                    <option>Campus Engineering Club</option>
                    <option>Verified Peer Tutor</option>
                    <option>Community Tech Clinic</option>
                    <option>Paid Campus Lab Assistant</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                    Track
                  </label>
                  <select
                    value={opTrack}
                    onChange={(e) => {
                      const next = e.target.value as SkillDomain;
                      setOpTrack(next);
                      setOpDomain(next);
                    }}
                    className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                  >
                    {SKILL_DOMAINS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                    Domain Tag
                  </label>
                  <input
                    required
                    value={opDomain}
                    onChange={(e) => setOpDomain(e.target.value)}
                    className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                    Min Score
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={opMinScore}
                    onChange={(e) => setOpMinScore(Number(e.target.value))}
                    className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                    Stipend / ROI
                  </label>
                  <input
                    required
                    value={opStipend}
                    onChange={(e) => setOpStipend(e.target.value)}
                    placeholder="$20/hr · 8 hrs/week"
                    className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                    Location
                  </label>
                  <input
                    required
                    value={opLocation}
                    onChange={(e) => setOpLocation(e.target.value)}
                    className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="font-mono text-[10.5px] uppercase text-[#5C5852]">
                  Description
                </label>
                <textarea
                  required
                  rows={3}
                  value={opDescription}
                  onChange={(e) => setOpDescription(e.target.value)}
                  placeholder="Describe the team mission, weekly expectations, and how verified transcripts unlock eligibility."
                  className="w-full px-3 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
                />
              </div>
              <button
                type="submit"
                disabled={creatingOpp}
                className="w-full py-2.5 text-[12.5px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px] hover:bg-[#2F2E2C] cursor-pointer disabled:opacity-50"
              >
                {creatingOpp ? 'Publishing Role…' : 'Publish Opportunity to Firestore'}
              </button>
            </form>
          </div>

          {/* Active Multi-Domain Catalog Ledger */}
          <section className="space-y-3">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#5C5852]">
              Active Curriculum Blueprints ({curricula.length})
            </h2>
            <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] divide-y divide-[#D6D1C7]">
              {curricula.map((c) => (
                <div
                  key={c.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#5C5852]">
                      {c.domain} · {c.checkType === 'code_and_video' ? 'Code + Video' : 'Case + Video'}{' '}
                      · {c.difficulty} · {c.estimatedMinutes} min
                      {c.isAiGenerated ? ' · AI Generated' : ' · Flagship'}
                    </p>
                    <p className="text-[15px] font-medium text-[#181817] mt-0.5">{c.title}</p>
                    <p className="text-[12.5px] text-[#5C5852]">{c.roleTitle}</p>
                  </div>
                  <Link
                    to={`/workspace?domain=${encodeURIComponent(c.domain)}`}
                    className="font-mono text-[11px] uppercase text-[#C83E2B] hover:underline whitespace-nowrap shrink-0"
                  >
                    Launch Check →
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
