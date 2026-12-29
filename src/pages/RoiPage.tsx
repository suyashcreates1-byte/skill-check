import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../context/SessionContext';

interface CollegeOption {
  unitId: string;
  name: string;
  city: string;
  state: string;
  defaultAnnualGap: number;
  inStateTuition: number;
}

interface MajorOption {
  cipCode: string;
  title: string;
  medianEarningsEarly: number;
}

interface SkillRoleSpec {
  domain: string;
  roleTitle: string;
  hourlyRate: number;
  freeResourceTitle: string;
  freeResourceProvider: string;
  freeResourceUrl: string;
}

const SKILL_ROLE_MAP: SkillRoleSpec[] = [
  {
    domain: 'Technology',
    roleTitle: 'AI / ML & Software Lab Assistant',
    hourlyRate: 22,
    freeResourceTitle: 'Stanford CS231n & MDN Systems Engineering Notes',
    freeResourceProvider: 'Open Courseware · Free',
    freeResourceUrl: 'https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Async_JS',
  },
  {
    domain: 'Biology',
    roleTitle: 'Bioinformatics Research Assistant',
    hourlyRate: 20,
    freeResourceTitle: 'Rosalind Bioinformatics Problem Archive',
    freeResourceProvider: 'Rosalind · Free Interactive',
    freeResourceUrl: 'https://rosalind.info/problems/locations/',
  },
  {
    domain: 'Commerce',
    roleTitle: 'HR / Business Development Fellow',
    hourlyRate: 19,
    freeResourceTitle: 'OpenStax Principles of Management & Strategy',
    freeResourceProvider: 'OpenStax · CC-BY Textbook',
    freeResourceUrl: 'https://openstax.org/details/books/principles-management',
  },
  {
    domain: 'Arts',
    roleTitle: 'Product / UX Design Fellow',
    hourlyRate: 19,
    freeResourceTitle: 'Nielsen Norman Group Usability Heuristics Guide',
    freeResourceProvider: 'NN/g · Open Articles',
    freeResourceUrl: 'https://www.nngroup.com/articles/ten-usability-heuristics/',
  },
];

function computeTotalTenYearRepayment(principal: number, aprPercent: number): number {
  if (principal <= 0) return 0;
  const months = 120;
  const monthlyRate = aprPercent / 100 / 12;
  if (monthlyRate <= 0) return principal;
  const payment = (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months));
  return payment * months;
}

function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(amount)));
}

export function RoiPage() {
  const { userReceipts, selectedDomain } = useSession();

  const [collegeQuery, setCollegeQuery] = useState('');
  const [colleges, setColleges] = useState<CollegeOption[]>([]);
  const [directorySource, setDirectorySource] = useState<'live' | 'fallback'>('fallback');
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [selectedCollege, setSelectedCollege] = useState<CollegeOption | null>(null);
  const [majors, setMajors] = useState<MajorOption[]>([]);
  const [selectedMajor, setSelectedMajor] = useState<string>('Computer Science');
  const [loadingColleges, setLoadingColleges] = useState(false);

  const [annualGap, setAnnualGap] = useState<number>(18000);
  const [yearsRemaining, setYearsRemaining] = useState<number>(3);
  const [weeklyHours, setWeeklyHours] = useState<number>(10);
  const [loanApr, setLoanApr] = useState<number>(6.5);

  const earnedDomains = useMemo(
    () => new Set(userReceipts.map((r) => r.domain)),
    [userReceipts]
  );

  const [checkedDomains, setCheckedDomains] = useState<string[]>([selectedDomain]);

  useEffect(() => {
    setCheckedDomains((prev) => {
      const merged = new Set(prev);
      merged.add(selectedDomain);
      for (const d of earnedDomains) {
        if (SKILL_ROLE_MAP.some((s) => s.domain === d)) {
          merged.add(d);
        }
      }
      return Array.from(merged);
    });
  }, [earnedDomains, selectedDomain]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const handle = setTimeout(async () => {
      setLoadingColleges(true);
      setDirectoryError(null);
      const abortTimer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(
          `/api/gradbuddy/colleges?q=${encodeURIComponent(collegeQuery.trim())}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          throw new Error(`Directory request returned HTTP ${res.status}.`);
        }
        const data = (await res.json()) as {
          source: 'live' | 'fallback';
          colleges: CollegeOption[];
        };
        if (!active) return;
        setDirectorySource(data.source);
        setColleges(data.colleges || []);
        if (data.colleges?.length) {
          setSelectedCollege((prev) => prev || data.colleges[0]);
        }
      } catch (err) {
        if (!active) return;
        setDirectorySource('fallback');
        setDirectoryError(
          err instanceof DOMException && err.name === 'AbortError'
            ? 'Directory timed out after 6s. Using baseline estimates.'
            : err instanceof Error
              ? err.message
              : 'Could not reach college directory.'
        );
      } finally {
        clearTimeout(abortTimer);
        if (active) setLoadingColleges(false);
      }
    }, 200);

    return () => {
      active = false;
      clearTimeout(handle);
      controller.abort();
    };
  }, [collegeQuery, retryToken]);

  useEffect(() => {
    if (!selectedCollege) return;
    let active = true;
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), 6000);
    (async () => {
      try {
        const res = await fetch(
          `/api/gradbuddy/colleges/${encodeURIComponent(selectedCollege.unitId)}/majors`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { majors?: MajorOption[] };
        if (!active) return;
        const list = data.majors || [];
        setMajors(list);
        if (list.length > 0 && !list.some((m) => m.title === selectedMajor)) {
          setSelectedMajor(list[0].title);
        }
      } catch {
        if (active) setMajors([]);
      } finally {
        clearTimeout(abortTimer);
      }
    })();
    return () => {
      active = false;
      clearTimeout(abortTimer);
      controller.abort();
    };
  }, [selectedCollege, selectedMajor]);

  const toggleDomain = (domain: string) => {
    setCheckedDomains((prev) =>
      prev.includes(domain) ? prev.filter((d) => d !== domain) : [...prev, domain]
    );
  };

  const unlockedRoles = useMemo(
    () => SKILL_ROLE_MAP.filter((r) => checkedDomains.includes(r.domain)),
    [checkedDomains]
  );

  const highestRole = useMemo(() => {
    if (unlockedRoles.length === 0) {
      return { roleTitle: 'Baseline Unverified Campus Role', hourlyRate: 12 };
    }
    return [...unlockedRoles].sort((a, b) => b.hourlyRate - a.hourlyRate)[0];
  }, [unlockedRoles]);

  const semesterOffset = highestRole.hourlyRate * weeklyHours * 15;
  const totalGapOverDegree = annualGap * yearsRemaining;
  const rawEarningsOverDegree = semesterOffset * 2 * yearsRemaining;
  const principalAvoided = Math.min(totalGapOverDegree, rawEarningsOverDegree);
  const remainingBorrowed = Math.max(0, totalGapOverDegree - principalAvoided);

  const repaymentWithoutOffset = computeTotalTenYearRepayment(totalGapOverDegree, loanApr);
  const repaymentWithOffset = computeTotalTenYearRepayment(remainingBorrowed, loanApr);
  const totalInterestWithout = Math.max(0, repaymentWithoutOffset - totalGapOverDegree);
  const totalInterestWith = Math.max(0, repaymentWithOffset - remainingBorrowed);
  const interestSaved10Yr = Math.max(0, totalInterestWithout - totalInterestWith);
  const netRepaymentSaved = Math.max(0, repaymentWithoutOffset - repaymentWithOffset);

  const barMax = Math.max(1, repaymentWithoutOffset);
  const withoutPrincipalPct = (totalGapOverDegree / barMax) * 100;
  const withoutInterestPct = (totalInterestWithout / barMax) * 100;
  const withPrincipalPct = (remainingBorrowed / barMax) * 100;
  const withInterestPct = (totalInterestWith / barMax) * 100;
  const savedPct = (netRepaymentSaved / barMax) * 100;

  const learningPath = useMemo(() => {
    const missing = SKILL_ROLE_MAP.filter((s) => !checkedDomains.includes(s.domain));
    return missing.length > 0 ? missing : SKILL_ROLE_MAP;
  }, [checkedDomains]);

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12 space-y-8">
      {/* Header */}
      <div className="pb-6 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-medium text-[#C6FF4D]">
            Education Economics
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-[#F5F5F5] mt-1.5">
            Skill-to-Education ROI Calculator
          </h1>
          <p className="text-[14px] text-[#A4A8B0] mt-2 max-w-[66ch]">
            Connect verified capabilities directly to paid roles and measure loan principal and 10-year interest avoided across your degree.
          </p>
        </div>
        <span className="font-mono text-[11px] text-[#A4A8B0] whitespace-nowrap self-start sm:self-end">
          Directory: {directorySource === 'live' ? 'Live GradBuddy API' : 'Baseline Dataset'}
        </span>
      </div>

      {directoryError && (
        <div className="p-3.5 border border-amber-400/35 bg-amber-950/30 rounded-[8px] text-[12.5px] text-amber-200 flex flex-wrap items-center justify-between gap-3">
          <span>{directoryError}</span>
          <button
            type="button"
            onClick={() => setRetryToken((n) => n + 1)}
            className="px-3 py-1 font-mono text-[11px] border border-amber-400/45 rounded-[6px] cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Inputs */}
        <div className="lg:col-span-5 glass-panel rounded-[12px] p-6 space-y-7">
          <div className="space-y-3">
            <label htmlFor="college-search-input" className="block text-[12.5px] font-semibold text-[#F5F5F5]">
              College &amp; Major Directory
            </label>
            <input
              id="college-search-input"
              type="text"
              value={collegeQuery}
              onChange={(e) => setCollegeQuery(e.target.value)}
              placeholder="Search university…"
              className="w-full px-3.5 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5] focus:outline-none focus:border-[#C6FF4D]/50"
            />
            <select
              aria-label="Select university"
              value={selectedCollege?.unitId || ''}
              onChange={(e) => {
                const hit = colleges.find((c) => c.unitId === e.target.value);
                if (hit) {
                  setSelectedCollege(hit);
                  setAnnualGap(hit.defaultAnnualGap);
                }
              }}
              className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
            >
              {loadingColleges && colleges.length === 0 ? (
                <option value="">Loading directory…</option>
              ) : (
                colleges.map((c) => (
                  <option key={c.unitId} value={c.unitId}>
                    {c.name} ({c.city}, {c.state})
                  </option>
                ))
              )}
            </select>
            <select
              aria-label="Select major"
              value={selectedMajor}
              onChange={(e) => setSelectedMajor(e.target.value)}
              className="w-full px-3 py-2 text-[13px] bg-[#0B0D11]/95 border border-white/[0.1] rounded-[6px] text-[#F5F5F5]"
            >
              {(majors.length > 0
                ? majors
                : [{ cipCode: '11.0701', title: 'Computer Science', medianEarningsEarly: 88000 }]
              ).map((m) => (
                <option key={m.cipCode + m.title} value={m.title}>
                  {m.title} ({formatUsd(m.medianEarningsEarly)}/yr early)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-5 pt-5 border-t border-white/[0.08]">
            {[
              { id: 'roi-gap', label: 'Annual Tuition & Living Gap', val: formatUsd(annualGap), min: 4000, max: 45000, step: 500, value: annualGap, onChange: setAnnualGap },
              { id: 'roi-years', label: 'Years Remaining', val: `${yearsRemaining} ${yearsRemaining === 1 ? 'year' : 'years'}`, min: 1, max: 4, step: 1, value: yearsRemaining, onChange: setYearsRemaining },
              { id: 'roi-hours', label: 'Weekly Paid Work Hours', val: `${weeklyHours} hrs/wk`, min: 4, max: 15, step: 1, value: weeklyHours, onChange: setWeeklyHours },
              { id: 'roi-apr', label: 'Student Loan APR', val: `${loanApr.toFixed(1)}%`, min: 2.5, max: 11, step: 0.1, value: loanApr, onChange: setLoanApr },
            ].map((s) => (
              <div key={s.id} className="space-y-1.5">
                <div className="flex justify-between text-[12px]">
                  <label htmlFor={s.id} className="text-[#A4A8B0]">
                    {s.label}
                  </label>
                  <span className="font-mono font-semibold text-[#F5F5F5] tabular-nums">
                    {s.val}
                  </span>
                </div>
                <input
                  id={s.id}
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={s.value}
                  onChange={(e) => s.onChange(Number(e.target.value))}
                  className="w-full accent-[#C6FF4D] cursor-pointer"
                />
              </div>
            ))}
          </div>

          <div className="space-y-3 pt-5 border-t border-white/[0.08]">
            <p className="text-[12.5px] font-semibold text-[#F5F5F5]">
              Verified Skill Tracks
            </p>
            <div className="divide-y divide-white/[0.06] border border-white/[0.08] bg-[#0B0D11]/85 rounded-[8px] overflow-hidden">
              {SKILL_ROLE_MAP.map((item) => {
                const isChecked = checkedDomains.includes(item.domain);
                const isEarned = earnedDomains.has(item.domain);
                return (
                  <label
                    key={item.domain}
                    className="p-3.5 flex items-start gap-3 cursor-pointer hover:bg-white/[0.03] transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleDomain(item.domain)}
                      className="mt-1 accent-[#C6FF4D] cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[13px] font-medium text-[#F5F5F5]">
                          {item.domain}
                        </span>
                        <span className="font-mono text-[11.5px] font-semibold text-[#C6FF4D] tabular-nums">
                          ${item.hourlyRate}/hr
                        </span>
                      </div>
                      <p className="text-[12px] text-[#A4A8B0] mt-0.5">
                        {item.roleTitle}
                        {isEarned ? ' · Verified' : ''}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Impact Ledger */}
        <div className="lg:col-span-7 space-y-6">
          <div className="space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.025em] text-[#F5F5F5]">
              {selectedCollege?.name || 'Projected Offset'} · {selectedMajor}
            </h2>
            <p className="font-mono text-[11.5px] text-[#A4A8B0]">
              {highestRole.roleTitle} (${highestRole.hourlyRate}/hr × {weeklyHours} hrs/wk × 15 wks)
            </p>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 glass-panel rounded-[12px] divide-y sm:divide-y-0 divide-white/[0.08] overflow-hidden">
            <div className="p-5 sm:border-r sm:border-b border-white/[0.08]">
              <dt className="text-[12px] text-[#A4A8B0]">Semester Tuition Offset</dt>
              <dd className="font-mono text-3xl font-semibold text-[#F5F5F5] mt-2 tabular-nums">
                {formatUsd(semesterOffset)}
              </dd>
            </div>
            <div className="p-5 sm:border-b border-white/[0.08]">
              <dt className="text-[12px] text-[#A4A8B0]">Principal Borrowed Avoided</dt>
              <dd className="font-mono text-3xl font-semibold text-emerald-300 mt-2 tabular-nums">
                {formatUsd(principalAvoided)}
              </dd>
            </div>
            <div className="p-5 sm:border-r border-white/[0.08]">
              <dt className="text-[12px] text-[#A4A8B0]">10-Year Interest Saved ({loanApr.toFixed(1)}%)</dt>
              <dd className="font-mono text-3xl font-semibold text-[#F5F5F5] mt-2 tabular-nums">
                {formatUsd(interestSaved10Yr)}
              </dd>
            </div>
            <div className="p-5 bg-[#C6FF4D]/[0.06]">
              <dt className="text-[12px] text-[#C6FF4D]">Net Repayment Saved</dt>
              <dd className="font-mono text-3xl font-semibold text-[#C6FF4D] mt-2 tabular-nums">
                {formatUsd(netRepaymentSaved)}
              </dd>
            </div>
          </dl>

          {/* Stacked Comparison Bar */}
          <div className="glass-panel rounded-[12px] p-6 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
                10-Year Total Repayment Comparison
              </h3>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#A4A8B0]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#3A4150]" /> Principal
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#EF4444]/80" /> Interest
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#C6FF4D]" /> Saved
                </span>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex justify-between font-mono text-[11.5px]">
                  <span className="text-[#A4A8B0]">Without Verified Skill Offset</span>
                  <span className="font-semibold text-[#F5F5F5] tabular-nums">
                    {formatUsd(repaymentWithoutOffset)}
                  </span>
                </div>
                <svg className="w-full h-7 block rounded-[4px] overflow-hidden" role="img" aria-label="Repayment without skill offset">
                  <rect x="0" y="0" width={`${withoutPrincipalPct}%`} height="28" fill="#3A4150" />
                  <rect x={`${withoutPrincipalPct}%`} y="0" width={`${withoutInterestPct}%`} height="28" fill="#EF4444" fillOpacity="0.8" />
                </svg>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between font-mono text-[11.5px]">
                  <span className="text-[#F5F5F5]">With SkillCheck Verified Roles</span>
                  <span className="font-semibold text-[#C6FF4D] tabular-nums">
                    {formatUsd(repaymentWithOffset)}
                  </span>
                </div>
                <svg className="w-full h-7 block rounded-[4px] overflow-hidden" role="img" aria-label="Repayment with SkillCheck verified roles">
                  <rect x="0" y="0" width="100%" height="28" fill="#171A21" />
                  <rect x="0" y="0" width={`${withPrincipalPct}%`} height="28" fill="#3A4150" />
                  <rect x={`${withPrincipalPct}%`} y="0" width={`${withInterestPct}%`} height="28" fill="#EF4444" fillOpacity="0.8" />
                  <rect x={`${Math.min(100, withPrincipalPct + withInterestPct)}%`} y="0" width={`${savedPct}%`} height="28" fill="#C6FF4D" />
                </svg>
              </div>
            </div>
          </div>

          {/* Open Learning Path */}
          <div className="space-y-3">
            <h3 className="text-[13px] font-semibold text-[#F5F5F5]">
              Zero-Cost Open Learning Path
            </h3>
            <div className="glass-panel rounded-[12px] divide-y divide-white/[0.08] overflow-hidden">
              {learningPath.map((item) => (
                <div
                  key={item.domain}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-[11px] font-medium text-[#C6FF4D]">
                      {item.domain} · Free
                    </p>
                    <p className="text-[14px] font-medium text-[#F5F5F5] mt-0.5">
                      {item.freeResourceTitle}
                    </p>
                    <p className="text-[12px] text-[#A4A8B0]">{item.freeResourceProvider}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <a
                      href={item.freeResourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[12px] font-medium text-[#A4A8B0] hover:text-[#F5F5F5]"
                    >
                      Open Guide
                    </a>
                    <Link
                      to={`/workspace?domain=${encodeURIComponent(item.domain)}`}
                      className="px-3 py-1.5 text-[11.5px] font-semibold border border-white/[0.14] bg-[#0B0D11]/85 text-[#F5F5F5] rounded-[6px] hover:border-[#C6FF4D]/50 whitespace-nowrap"
                    >
                      Verify
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
