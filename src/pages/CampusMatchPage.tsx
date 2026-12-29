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
  { id: 'Paid Campus Lab Assistant', label: 'Paid Roles' },
  { id: 'Campus Engineering Club', label: 'Collectives' },
  { id: 'Community Tech Clinic', label: 'Clinics' },
  { id: 'Verified Peer Tutor', label: 'Tutoring' },
  { id: 'Hackathon Team', label: 'Sprint Teams' },
];

interface MatchEntry {
  opportunity: CommunityOpportunity;
  matchedReceipt: SkillReceipt | null;
}

function statusPillClass(status: ApplicationStatus) {
  if (status === 'approved') return 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300';
  if (status === 'revision_requested') return 'border-amber-400/35 bg-amber-500/12 text-amber-300';
  if (status === 'rejected') return 'border-red-400/35 bg-red-500/12 text-red-300';
  return 'border-white/[0.16] bg-white/[0.06] text-[#F5F5F5]';
}

function statusText(status: ApplicationStatus) {
  if (status === 'approved') return 'Approved';
  if (status === 'revision_requested') return 'Revision Requested';
  if (status === 'rejected') return 'Rejected';
  return 'Pending Review';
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
        `Application submitted (${appId}) for review using credential ${r.serialNumber}.`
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
      <div className="pb-6 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-medium text-[#C6FF4D]">
            Zero-Leak Matching · Human Reviewed
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-[#F5F5F5] mt-1.5">
            Opportunity Match
          </h1>
          <p className="text-[14px] text-[#A4A8B0] mt-2 max-w-[66ch]">
            Apply directly to research roles, teams, and paid positions with verified credentials while keeping raw source code private.
          </p>
        </div>
        {!user && (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] cursor-pointer whitespace-nowrap self-start sm:self-end"
          >
            Sign in to Match
          </button>
        )}
      </div>

      {appSuccess && (
        <div className="p-3.5 border border-emerald-400/35 bg-emerald-950/35 rounded-[8px] text-[12.5px] text-emerald-200 flex items-center justify-between gap-4">
          <span>{appSuccess}</span>
          <button type="button" onClick={() => setAppSuccess(null)} className="font-mono text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}
      {appError && (
        <div className="p-3.5 border border-red-400/35 bg-red-950/40 rounded-[8px] text-[12.5px] text-red-200 flex items-center justify-between gap-4">
          <span>{appError}</span>
          <button type="button" onClick={() => setAppError(null)} className="font-mono text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* My Applications */}
      {user && (
        <section className="glass-panel rounded-[12px] divide-y divide-white/[0.08] overflow-hidden">
          <div className="px-5 py-3.5 flex items-center justify-between gap-3 bg-white/[0.02]">
            <h2 className="text-[13px] font-semibold text-[#F5F5F5]">
              My Applications ({applications.length})
            </h2>
            <button
              type="button"
              onClick={() => void loadMyApplications()}
              className="text-[12px] text-[#A4A8B0] hover:text-[#F5F5F5] cursor-pointer"
            >
              Refresh
            </button>
          </div>
          {loadingApps ? (
            <p className="px-5 py-4 text-[13px] text-[#A4A8B0]">Loading applications…</p>
          ) : applications.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-[#A4A8B0]">
              No applications submitted yet. Unlock a matching role below to apply with your credential.
            </p>
          ) : (
            applications.map((app) => (
              <div key={app.id} className="px-5 py-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[14px] font-medium text-[#F5F5F5]">{app.opportunityTitle}</p>
                    <p className="font-mono text-[11px] text-[#A4A8B0]">
                      {app.receiptId} · Score {app.receiptScore}/100
                      {app.reviewerName ? ` · Reviewed by ${app.reviewerName}` : ''}
                    </p>
                  </div>
                  <span className={`font-mono text-[10.5px] font-medium px-2.5 py-0.5 border rounded-full ${statusPillClass(app.status)}`}>
                    {statusText(app.status)}
                  </span>
                </div>
                {app.humanRubricNotes && (
                  <p className="text-[12.5px] text-[#F5F5F5]/90 bg-[#0B0D11]/85 border border-white/[0.08] rounded-[6px] px-3.5 py-2">
                    <span className="text-[#A4A8B0] mr-2">Feedback:</span>
                    {app.humanRubricNotes}
                  </p>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* Filters */}
      <div className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5 p-1 glass-panel rounded-[8px] w-fit">
          {CATEGORY_FILTERS.map((cat) => {
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-3 py-1.5 text-[12px] font-medium rounded-[6px] transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#C6FF4D] text-[#08090B]'
                    : 'text-[#A4A8B0] hover:text-[#F5F5F5]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        <p className="font-mono text-[11.5px] text-[#A4A8B0] tabular-nums whitespace-nowrap">
          Track: <span className="text-[#F5F5F5]">{selectedDomain}</span> · Unlocked:{' '}
          <span className="text-[#C6FF4D] font-semibold">
            {unlockedCount}/{filteredOpportunities.length}
          </span>
        </p>
      </div>

      {/* Opportunities Grid */}
      {catalogLoading && filteredOpportunities.length === 0 ? (
        <p className="py-10 text-sm text-[#A4A8B0]">Loading opportunities…</p>
      ) : filteredOpportunities.length === 0 ? (
        <div className="glass-panel rounded-[12px] p-10 space-y-3">
          <p className="text-[12px] font-medium text-[#C6FF4D]">
            No {selectedDomain} Roles Yet
          </p>
          <p className="text-[14px] text-[#A4A8B0] max-w-[60ch]">
            Switch domains using the top bar selector, or publish a role from the Reviewer Desk.
          </p>
          <Link
            to="/review"
            className="inline-block px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px]"
          >
            Open Reviewer Desk
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleEntries.map((entry) => {
            const { opportunity: opp, matchedReceipt } = entry;
            const existingApp = appliedByOpp.get(opp.id);
            const isUnlocked = Boolean(matchedReceipt);

            return (
              <article
                key={opp.id}
                className="glass-panel rounded-[12px] p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start"
              >
                <div className="lg:col-span-8 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[#A4A8B0]">
                    <span>{opp.orgName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{opp.locationType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[#C6FF4D]">{opp.estimatedStipendOrRoi}</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#F5F5F5]">
                    {opp.title}
                  </h2>
                  <p className="text-[13.5px] leading-[1.65] text-[#A4A8B0] max-w-[66ch]">
                    {opp.description}
                  </p>
                </div>

                <div className="lg:col-span-4 lg:text-right flex flex-col lg:items-end justify-between gap-3 pt-1">
                  {existingApp ? (
                    <>
                      <span className={`font-mono text-[10.5px] font-medium px-2.5 py-1 border rounded-full ${statusPillClass(existingApp.status)}`}>
                        {statusText(existingApp.status)}
                      </span>
                      <p className="font-mono text-[11px] text-[#A4A8B0]">
                        {existingApp.receiptId}
                      </p>
                    </>
                  ) : isUnlocked && matchedReceipt ? (
                    <>
                      <span className="font-mono text-[10.5px] font-medium text-[#C6FF4D] border border-[#C6FF4D]/35 bg-[#C6FF4D]/10 px-2.5 py-1 rounded-full">
                        Eligible · Matched
                      </span>
                      <p className="font-mono text-[11px] text-[#A4A8B0] tabular-nums">
                        {matchedReceipt.serialNumber} · {matchedReceipt.score}/100
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setApplicantNote('');
                          setModalEntry(entry);
                        }}
                        className="mt-1 px-4 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Apply with Proof
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="font-mono text-[11px] text-[#A4A8B0]">
                        Requires {opp.requiredDomain} {opp.minScore}+
                      </span>
                      <Link
                        to={`/workspace?domain=${encodeURIComponent(opp.requiredDomain)}`}
                        className="mt-1 px-4 py-2 text-[12px] font-medium border border-white/[0.14] bg-[#0B0D11]/85 text-[#F5F5F5] rounded-[6px] hover:border-[#C6FF4D]/50 transition-colors whitespace-nowrap"
                      >
                        Verify in Workspace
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
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalEntry(null)}
        >
          <div
            className="w-full max-w-[720px] max-h-[92vh] overflow-y-auto bg-[#111318]/95 backdrop-blur-md border border-white/[0.12] rounded-[12px] p-6 sm:p-8 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="pb-4 border-b border-white/[0.08] flex items-start justify-between gap-4">
              <div>
                <p className="text-[12px] font-medium text-[#C6FF4D]">
                  Zero-Leak Application Packet
                </p>
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#F5F5F5] mt-1">
                  Apply for Review
                </h2>
                <p className="text-[13px] text-[#A4A8B0] mt-1">
                  {modalEntry.opportunity.title} · {modalEntry.opportunity.orgName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalEntry(null)}
                className="text-[12px] text-[#A4A8B0] hover:text-[#F5F5F5] px-2.5 py-1 border border-white/[0.12] rounded-[6px] cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 border border-white/[0.08] rounded-[8px] divide-y md:divide-y-0 md:divide-x divide-white/[0.08] overflow-hidden">
              <div className="p-4 bg-emerald-500/[0.05] space-y-2 text-[12.5px]">
                <p className="text-[11px] font-semibold text-emerald-300">
                  Shared With Reviewer
                </p>
                <p className="font-mono text-[#F5F5F5]">Credential: {modalEntry.matchedReceipt.serialNumber}</p>
                <p className="font-mono text-[#F5F5F5]">Score: {modalEntry.matchedReceipt.score}/100</p>
                <p className="text-[#A4A8B0]">
                  {modalEntry.matchedReceipt.videoEvidenceId ? 'Video defense attached (authenticated read)' : 'No video attached'}
                </p>
                <p className="text-[#A4A8B0]">Explanation &amp; process milestones</p>
              </div>
              <div className="p-4 bg-[#0B0D11]/85 space-y-2 text-[12.5px]">
                <p className="text-[11px] font-semibold text-[#F5F5F5]">
                  Kept Strictly Private
                </p>
                <p className="text-[#A4A8B0]">Raw source code (SHA-256 hash only)</p>
                <p className="text-[#A4A8B0]">Unpublished repository files</p>
                <p className="text-[#A4A8B0]">Public access to raw video bytes</p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="applicant-note" className="block text-[12px] text-[#A4A8B0]">
                Optional Note for Reviewer
              </label>
              <textarea
                id="applicant-note"
                rows={3}
                value={applicantNote}
                onChange={(e) => setApplicantNote(e.target.value)}
                placeholder="Share availability or brief context…"
                className="w-full p-3 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[8px] text-[#F5F5F5] focus:outline-none focus:border-[#C6FF4D]/50"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setModalEntry(null)}
                className="px-4 py-2 text-[12px] font-medium border border-white/[0.12] text-[#F5F5F5] rounded-[6px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingApp}
                onClick={() => void handleSubmitApplication()}
                className="px-5 py-2 text-[12px] font-semibold bg-[#C6FF4D] text-[#08090B] rounded-[6px] hover:bg-[#B6F039] cursor-pointer disabled:opacity-50"
              >
                {submittingApp ? 'Submitting…' : 'Submit Application'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
