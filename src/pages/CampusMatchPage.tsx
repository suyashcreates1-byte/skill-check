import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../context/SessionContext';
import { createApplication, fetchMyApplications } from '../services/firestoreService';
import type {
  ApplicationRecord,
  ApplicationStatus,
  CommunityOpportunity,
  SkillReceipt,
} from '../types/skillcheck';

const CATEGORY_FILTERS = [
  { id: 'All', label: 'All' },
  { id: 'Hackathon Team', label: 'Hackathon Teams' },
  { id: 'Campus Engineering Club', label: 'Campus Clubs' },
  { id: 'Verified Peer Tutor', label: 'Peer Tutoring' },
  { id: 'Community Tech Clinic', label: 'Community Clinics' },
  { id: 'Paid Campus Lab Assistant', label: 'Paid Campus Roles' },
];

interface MatchEntry {
  opportunity: CommunityOpportunity;
  matchedReceipt: SkillReceipt | null;
}

function badgeClass(status: ApplicationStatus) {
  if (status === 'approved') return 'border-[#1F513B] bg-[#EFF4F1] text-[#1F513B]';
  if (status === 'revision_requested') return 'border-[#9A6B16] bg-[#FAF4E8] text-[#7A520D]';
  if (status === 'rejected') return 'border-[#C83E2B] bg-[#FBECE9] text-[#7E2317]';
  return 'border-[#181817] bg-[#ECE8DF] text-[#181817]';
}

function statusText(status: ApplicationStatus) {
  if (status === 'approved') return 'APPROVED';
  if (status === 'revision_requested') return 'REVISION REQUESTED';
  if (status === 'rejected') return 'REJECTED';
  return 'PENDING HUMAN REVIEW';
}

export function CampusMatchPage() {
  const {
    user,
    profile,
    selectedDomain,
    filteredOpportunities,
    userReceipts,
    catalogLoading,
    signInWithGoogle,
  } = useSession();

  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [appError, setAppError] = useState<string | null>(null);
  const [appSuccess, setAppSuccess] = useState<string | null>(null);

  const [modalEntry, setModalEntry] = useState<MatchEntry | null>(null);
  const [applicantNote, setApplicantNote] = useState('');
  const [submittingApp, setSubmittingApp] = useState(false);

  const loadMyApplications = useCallback(async () => {
    if (!user) {
      setApplications([]);
      return;
    }
    setLoadingApps(true);
    try {
      const list = await fetchMyApplications(user.uid);
      setApplications(list);
    } catch (err) {
      setAppError(
        err instanceof Error ? err.message : 'Unable to fetch your applications from Firestore.'
      );
    } finally {
      setLoadingApps(false);
    }
  }, [user]);

  useEffect(() => {
    void loadMyApplications();
  }, [loadMyApplications]);

  const matchEntries = useMemo<MatchEntry[]>(() => {
    return filteredOpportunities.map((opp) => {
      const oppTrack = (opp.track || opp.requiredDomain).toLowerCase();
      const candidates = userReceipts
        .filter((r) => {
          const recDomain = r.domain.toLowerCase();
          return (
            (recDomain === opp.requiredDomain.toLowerCase() || recDomain === oppTrack) &&
            r.score >= opp.minScore
          );
        })
        .sort((a, b) => b.score - a.score);
      return {
        opportunity: opp,
        matchedReceipt: candidates[0] || null,
      };
    });
  }, [filteredOpportunities, userReceipts]);

  const unlockedCount = useMemo(
    () => matchEntries.filter((e) => e.matchedReceipt !== null).length,
    [matchEntries]
  );

  const visibleEntries = useMemo(() => {
    if (categoryFilter === 'All') return matchEntries;
    return matchEntries.filter((e) => e.opportunity.type === categoryFilter);
  }, [matchEntries, categoryFilter]);

  const appliedByOpp = useMemo(() => {
    const map = new Map<string, ApplicationRecord>();
    for (const app of applications) {
      map.set(app.opportunityId, app);
    }
    return map;
  }, [applications]);

  const handleSubmitApplication = async () => {
    if (!user || !modalEntry?.matchedReceipt) return;
    setSubmittingApp(true);
    setAppError(null);
    setAppSuccess(null);
    try {
      const r = modalEntry.matchedReceipt;
      const appId = await createApplication({
        applicantUid: user.uid,
        applicantName: profile?.displayName || user.displayName || r.studentName,
        applicantEmail: user.email || '',
        opportunityId: modalEntry.opportunity.id,
        opportunityTitle: modalEntry.opportunity.title,
        receiptId: r.serialNumber,
        receiptScore: r.score,
        receiptAttestationMode: r.attestationMode,
        videoEvidenceId: r.videoEvidenceId || '',
        explanationText: r.explanationText || '',
        applicantNote: applicantNote.trim(),
      });
      setModalEntry(null);
      setApplicantNote('');
      setAppSuccess(
        `Application submitted (${appId}) for Human Review using receipt ${r.serialNumber}.`
      );
      await loadMyApplications();
    } catch (err) {
      setAppError(
        err instanceof Error ? err.message : 'Unable to submit application to Cloud Firestore.'
      );
    } finally {
      setSubmittingApp(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12 space-y-6">
      {/* Header */}
      <div className="pb-6 border-b border-[#D6D1C7] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
            Zero-Leak Opportunity Matching · Human Reviewed
          </p>
          <h1 className="font-display text-4xl text-[#181817] mt-1.5">
            Campus &amp; Community Match
          </h1>
          <p className="text-[14px] text-[#5C5852] mt-2 max-w-[66ch]">
            Apply to campus teams, fellowships, and paid roles using real Firestore receipts and video walkthrough proof. Raw source code remains private and hashed.
          </p>
        </div>
        {!user && (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="px-4 py-2 text-[12px] font-medium bg-[#C83E2B] text-[#F6F4EF] rounded-[2px] cursor-pointer whitespace-nowrap self-start sm:self-end"
          >
            Sign in with Google to Match
          </button>
        )}
      </div>

      {/* Inline Toast Banners */}
      {appSuccess && (
        <div className="p-3.5 border border-[#1F513B] bg-[#EFF4F1] rounded-[2px] text-[12.5px] text-[#1F513B] flex items-center justify-between gap-4">
          <span>{appSuccess}</span>
          <button type="button" onClick={() => setAppSuccess(null)} className="font-mono text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}
      {appError && (
        <div className="p-3.5 border border-[#C83E2B] bg-[#FBECE9] rounded-[2px] text-[12.5px] text-[#7E2317] flex items-center justify-between gap-4">
          <span>{appError}</span>
          <button type="button" onClick={() => setAppError(null)} className="font-mono text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* My Applications & Human Review Status Ledger */}
      {user && (
        <section className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] divide-y divide-[#D6D1C7]">
          <div className="px-5 py-3 flex items-center justify-between gap-3">
            <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#181817]">
              My Applications &amp; Human Review Status ({applications.length})
            </h2>
            <button
              type="button"
              onClick={() => void loadMyApplications()}
              className="font-mono text-[10.5px] text-[#5C5852] underline hover:text-[#181817] cursor-pointer"
            >
              Refresh Status
            </button>
          </div>
          {loadingApps ? (
            <p className="px-5 py-4 text-[13px] text-[#5C5852]">Loading your applications…</p>
          ) : applications.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-[#5C5852]">
              No applications submitted yet. Unlock an opportunity below and click <strong>Apply with Zero-Leak Proof</strong>.
            </p>
          ) : (
            applications.map((app) => (
              <div key={app.id} className="px-5 py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[14px] font-medium text-[#181817]">{app.opportunityTitle}</p>
                    <p className="font-mono text-[11px] text-[#5C5852]">
                      Receipt {app.receiptId} · Score {app.receiptScore}/100
                      {app.reviewerName ? ` · Reviewed by ${app.reviewerName}` : ''}
                    </p>
                  </div>
                  <span className={`font-mono text-[10.5px] font-semibold px-2.5 py-1 border rounded-[2px] ${badgeClass(app.status)}`}>
                    {statusText(app.status)}
                  </span>
                </div>
                {app.humanRubricNotes && (
                  <p className="text-[13px] text-[#181817] bg-[#F6F4EF] border-l-2 border-[#1F513B] pl-3 py-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#5C5852] mr-2">
                      Reviewer Feedback:
                    </span>
                    {app.humanRubricNotes}
                  </p>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* Filter & Summary Strip */}
      <div className="py-4 border-b border-[#D6D1C7] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORY_FILTERS.map((cat) => {
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-3 py-1.5 text-[12px] font-medium rounded-[2px] border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#181817] text-[#F6F4EF] border-[#181817]'
                    : 'bg-transparent text-[#5C5852] border-[#D6D1C7] hover:text-[#181817] hover:border-[#181817]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        <p className="font-mono text-[11px] tracking-[0.06em] text-[#181817] tabular-nums whitespace-nowrap">
          TRACK: {selectedDomain.toUpperCase()} · UNLOCKED: {unlockedCount} /{' '}
          {filteredOpportunities.length}
        </p>
      </div>

      {/* Opportunities Ledger */}
      {catalogLoading && filteredOpportunities.length === 0 ? (
        <p className="py-10 text-sm text-[#5C5852]">Loading opportunities from Cloud Firestore…</p>
      ) : filteredOpportunities.length === 0 ? (
        <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-10 space-y-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#C83E2B]">
            No {selectedDomain} Opportunities Published Yet
          </p>
          <p className="text-[14px] text-[#5C5852] max-w-[60ch]">
            Switch domains using the header selector, or enter a recruiter/judge invite code at the Reviewer Desk to initialize the flagship multi-domain catalog or publish a role.
          </p>
          <Link
            to="/review"
            className="inline-block px-4 py-2 text-[12px] font-medium bg-[#181817] text-[#F6F4EF] rounded-[2px]"
          >
            Open Reviewer Desk →
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-[#D6D1C7] border-b border-[#D6D1C7]">
          {visibleEntries.map((entry) => {
            const { opportunity: opp, matchedReceipt } = entry;
            const existingApp = appliedByOpp.get(opp.id);
            const isUnlocked = Boolean(matchedReceipt);

            return (
              <article
                key={opp.id}
                className="py-7 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start"
              >
                <div className="lg:col-span-7 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#5C5852]">
                    <span>{opp.type}</span>
                    <span aria-hidden="true">·</span>
                    <span>{opp.locationType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#1F513B] font-medium">{opp.estimatedStipendOrRoi}</span>
                  </div>
                  <h2 className="font-display text-[26px] leading-snug text-[#181817]">
                    {opp.title}
                  </h2>
                  <p className="text-[13px] font-medium text-[#181817]">{opp.orgName}</p>
                  <p className="text-[13.5px] leading-[1.65] text-[#5C5852] max-w-[64ch]">
                    {opp.description}
                  </p>
                </div>

                <div className="lg:col-span-5 lg:text-right flex flex-col lg:items-end justify-between gap-3 pt-1">
                  {existingApp ? (
                    <>
                      <span className={`font-mono text-[10.5px] font-semibold px-2.5 py-1 border rounded-[2px] ${badgeClass(existingApp.status)}`}>
                        {statusText(existingApp.status)}
                      </span>
                      <p className="font-mono text-[11.5px] text-[#5C5852]">
                        Submitted with {existingApp.receiptId}
                      </p>
                    </>
                  ) : isUnlocked && matchedReceipt ? (
                    <>
                      <span className="font-mono text-[10.5px] font-semibold tracking-[0.12em] uppercase text-[#1F513B] border border-[#1F513B] bg-[#EFF4F1] px-2.5 py-1 rounded-[2px]">
                        ELIGIBLE · RECEIPT MATCHED
                      </span>
                      <p className="font-mono text-[11.5px] text-[#5C5852] tabular-nums">
                        Matched via {matchedReceipt.serialNumber} · Score {matchedReceipt.score}/100
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setApplicantNote('');
                          setModalEntry(entry);
                        }}
                        className="mt-1 px-4 py-2 text-[12px] font-medium bg-[#1F513B] text-[#F6F4EF] rounded-[2px] hover:bg-[#173E2D] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Apply with Zero-Leak Proof
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="font-mono text-[10.5px] font-medium tracking-[0.08em] uppercase text-[#5C5852] border border-[#D6D1C7] bg-[#ECE8DF]/70 px-2.5 py-1 rounded-[2px]">
                        REQUIRES {opp.requiredDomain} &gt;= {opp.minScore}
                      </span>
                      <Link
                        to={`/workspace?domain=${encodeURIComponent(opp.requiredDomain)}`}
                        className="mt-1 px-4 py-2 text-[12px] font-medium border border-[#181817] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:bg-[#181817] hover:text-[#F6F4EF] transition-colors whitespace-nowrap"
                      >
                        Verify Skill in Workspace →
                      </Link>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Zero-Leak Application Modal */}
      {modalEntry && modalEntry.matchedReceipt && (
        <div
          className="fixed inset-0 z-50 bg-[#181817]/45 flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalEntry(null)}
        >
          <div
            className="w-full max-w-[740px] max-h-[92vh] overflow-y-auto bg-[#FBFAF6] border border-[#181817] rounded-[3px] p-6 sm:p-8 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pb-4 border-b border-[#D6D1C7] flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#1F513B]">
                  Zero-Leak Application Packet
                </p>
                <h2 className="font-display text-3xl text-[#181817] mt-1">
                  Apply for Human Review
                </h2>
                <p className="text-[13px] text-[#5C5852] mt-1">
                  {modalEntry.opportunity.title} · {modalEntry.opportunity.orgName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalEntry(null)}
                className="font-mono text-[11px] text-[#5C5852] hover:text-[#181817] px-2 py-1 border border-[#D6D1C7] rounded-[2px] cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 border border-[#D6D1C7] rounded-[3px] divide-y md:divide-y-0 md:divide-x divide-[#D6D1C7]">
              <div className="p-4 bg-[#EFF4F1]/45 space-y-2 text-[12.5px]">
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#1F513B]">
                  Shared With Reviewer
                </p>
                <p className="font-mono">Receipt: <strong>{modalEntry.matchedReceipt.serialNumber}</strong></p>
                <p className="font-mono">Score: <strong>{modalEntry.matchedReceipt.score}/100</strong></p>
                <p className="font-mono">
                  Video Proof: {modalEntry.matchedReceipt.videoEvidenceId ? 'Attached (authenticated read)' : 'None attached'}
                </p>
                <p className="text-[#5C5852]">1-sentence reasoning explanation &amp; process milestones</p>
              </div>
              <div className="p-4 bg-[#F6F4EF] space-y-2 text-[12.5px]">
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[#C83E2B]">
                  Kept Strictly Private
                </p>
                <p>Raw student source code (SHA-256 hash only)</p>
                <p>Unpublished repository files</p>
                <p>Public access to raw video walkthrough bytes</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="applicant-note"
                className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]"
              >
                Optional Note for Human Reviewer
              </label>
              <textarea
                id="applicant-note"
                rows={3}
                value={applicantNote}
                onChange={(e) => setApplicantNote(e.target.value)}
                placeholder="Share availability or why you are interested in this team…"
                className="w-full p-3 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setModalEntry(null)}
                className="px-4 py-2 text-[12px] font-medium border border-[#D6D1C7] rounded-[2px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingApp}
                onClick={() => void handleSubmitApplication()}
                className="px-5 py-2 text-[12px] font-medium bg-[#1F513B] text-[#F6F4EF] rounded-[2px] hover:bg-[#173E2D] cursor-pointer disabled:opacity-50"
              >
                {submittingApp ? 'Submitting…' : 'Submit Application to Reviewer Desk'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
