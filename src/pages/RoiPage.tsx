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
  const payment =
    (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months));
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

  // Pre-check domains earned from actual verified receipts + active track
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

  // Fetch colleges from cached GradBuddy proxy with AbortController timeout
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
            ? 'GradBuddy directory timed out after 6s. Using offline baseline estimates.'
            : err instanceof Error
              ? err.message
              : 'Could not reach GradBuddy directory.'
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

  // Load majors for selected college with AbortController timeout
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

  // Deterministic Financial Impact Math (15 weeks/semester, 2 semesters/year)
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
      <div className="pb-6 border-b border-[#D6D1C7] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
            GradBuddy Education Economics Track
          </p>
          <h1 className="font-display text-4xl text-[#181817] mt-1.5">
            Skill-to-Education ROI Calculator
          </h1>
          <p className="text-[14px] text-[#5C5852] mt-2 max-w-[66ch]">
            Connect verified hands-on skills directly to paid campus roles and measure how much student-loan principal and 10-year interest you avoid over your degree.
          </p>
        </div>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#5C5852] border border-[#D6D1C7] bg-[#ECE8DF] px-2.5 py-1 rounded-[2px] whitespace-nowrap self-start sm:self-end">
          DIRECTORY: {directorySource === 'live' ? 'LIVE GRADBUDDY API' : 'OFFLINE FALLBACK'}
        </span>
      </div>

      {directoryError && (
        <div className="p-3.5 border border-[#C83E2B]/50 bg-[#FBECE9] rounded-[2px] text-[12.5px] text-[#7E2317] flex flex-wrap items-center justify-between gap-3">
          <span>{directoryError}</span>
          <button
            type="button"
            onClick={() => setRetryToken((n) => n + 1)}
            className="px-3 py-1 font-mono text-[11px] uppercase border border-[#C83E2B] bg-[#F6F4EF] text-[#7E2317] rounded-[2px] cursor-pointer"
          >
            Retry Directory
          </button>
        </div>
      )}

      {/* 2-Column Asymmetric Editorial Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 border-b border-[#D6D1C7] pb-12">
        {/* LEFT COLUMN: Inputs & Verified Skills */}
        <div className="lg:col-span-5 space-y-8 lg:pr-6 lg:border-r border-[#D6D1C7]">
          {/* College & Major Picker */}
          <div className="space-y-3">
            <label
              htmlFor="college-search-input"
              className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]"
            >
              College &amp; Major Directory
            </label>
            <input
              id="college-search-input"
              type="text"
              value={collegeQuery}
              onChange={(e) => setCollegeQuery(e.target.value)}
              placeholder="Search university (e.g. Berkeley, Georgia Tech)…"
              className="w-full px-3.5 py-2 text-[13px] bg-[#FAF8F3] border border-[#D6D1C7] rounded-[2px] text-[#181817]"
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
              className="w-full px-3 py-2 text-[13px] bg-[#FBFAF6] border border-[#D6D1C7] rounded-[2px] text-[#181817]"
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
              className="w-full px-3 py-2 text-[13px] bg-[#FBFAF6] border border-[#D6D1C7] rounded-[2px] text-[#181817]"
            >
              {(majors.length > 0
                ? majors
                : [{ cipCode: '11.0701', title: 'Computer Science', medianEarningsEarly: 88000 }]
              ).map((m) => (
                <option key={m.cipCode + m.title} value={m.title}>
                  {m.title} (est. early career {formatUsd(m.medianEarningsEarly)}/yr)
                </option>
              ))}
            </select>
          </div>

          {/* Numeric Sliders */}
          <div className="space-y-5 pt-5 border-t border-[#D6D1C7]">
            <div className="space-y-1.5">
              <div className="flex justify-between font-mono text-[11.5px]">
                <label htmlFor="roi-gap" className="text-[#5C5852]">
                  Annual Tuition &amp; Living Gap
                </label>
                <span className="font-semibold text-[#181817] tabular-nums">
                  {formatUsd(annualGap)}
                </span>
              </div>
              <input
                id="roi-gap"
                type="range"
                min={4000}
                max={45000}
                step={500}
                value={annualGap}
                onChange={(e) => setAnnualGap(Number(e.target.value))}
                className="w-full accent-[#C83E2B] cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between font-mono text-[11.5px]">
                <label htmlFor="roi-years" className="text-[#5C5852]">
                  Years Remaining in Degree
                </label>
                <span className="font-semibold text-[#181817] tabular-nums">
                  {yearsRemaining} {yearsRemaining === 1 ? 'year' : 'years'}
                </span>
              </div>
              <input
                id="roi-years"
                type="range"
                min={1}
                max={4}
                step={1}
                value={yearsRemaining}
                onChange={(e) => setYearsRemaining(Number(e.target.value))}
                className="w-full accent-[#C83E2B] cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between font-mono text-[11.5px]">
                <label htmlFor="roi-hours" className="text-[#5C5852]">
                  Weekly Paid Campus Work Hours
                </label>
                <span className="font-semibold text-[#181817] tabular-nums">
                  {weeklyHours} hrs/wk
                </span>
              </div>
              <input
                id="roi-hours"
                type="range"
                min={4}
                max={15}
                step={1}
                value={weeklyHours}
                onChange={(e) => setWeeklyHours(Number(e.target.value))}
                className="w-full accent-[#C83E2B] cursor-pointer"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between font-mono text-[11.5px]">
                <label htmlFor="roi-apr" className="text-[#5C5852]">
                  Student Loan APR
                </label>
                <span className="font-semibold text-[#181817] tabular-nums">
                  {loanApr.toFixed(1)}%
                </span>
              </div>
              <input
                id="roi-apr"
                type="range"
                min={2.5}
                max={11}
                step={0.1}
                value={loanApr}
                onChange={(e) => setLoanApr(Number(e.target.value))}
                className="w-full accent-[#C83E2B] cursor-pointer"
              />
            </div>
          </div>

          {/* Verified SkillCheck Domains Checklist */}
          <div className="space-y-3 pt-5 border-t border-[#D6D1C7]">
            <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]">
              Verified SkillCheck Domains
            </p>
            <div className="divide-y divide-[#D6D1C7] border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px]">
              {SKILL_ROLE_MAP.map((item) => {
                const isChecked = checkedDomains.includes(item.domain);
                const isEarned = earnedDomains.has(item.domain);
                return (
                  <label
                    key={item.domain}
                    className="p-3.5 flex items-start gap-3 cursor-pointer hover:bg-[#ECE8DF]/45 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleDomain(item.domain)}
                      className="mt-1 accent-[#1F513B] cursor-pointer"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-[13.5px] font-medium text-[#181817]">
                          {item.domain}
                        </span>
                        <span className="font-mono text-[11.5px] font-semibold text-[#1F513B] tabular-nums">
                          ${item.hourlyRate}/hr
                        </span>
                      </div>
                      <p className="text-[12px] text-[#5C5852] mt-0.5">
                        {item.roleTitle}
                        {isEarned ? ' · Receipt verified' : ' · Toggle to model'}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Deterministic Financial Impact Ledger */}
        <div className="lg:col-span-7 space-y-8">
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]">
              Deterministic Financial Impact Ledger
            </p>
            <h2 className="font-display text-3xl text-[#181817]">
              {selectedCollege?.name || 'Projected Campus Offset'} · {selectedMajor}
            </h2>
            <p className="font-mono text-[11.5px] text-[#1F513B]">
              Modeled Role: {highestRole.roleTitle} (${highestRole.hourlyRate}/hr × {weeklyHours} hrs/wk × 15 wks/sem)
            </p>
          </div>

          {/* 4 Tabular KPIs */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] divide-y sm:divide-y-0 divide-[#D6D1C7]">
            <div className="p-5 sm:border-r sm:border-b border-[#D6D1C7]">
              <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#5C5852]">
                Estimated Semester Tuition Offset
              </dt>
              <dd className="font-mono text-3xl font-semibold text-[#181817] mt-2 tabular-nums">
                {formatUsd(semesterOffset)}
              </dd>
            </div>
            <div className="p-5 sm:border-b border-[#D6D1C7]">
              <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#5C5852]">
                Principal Borrowed Avoided
              </dt>
              <dd className="font-mono text-3xl font-semibold text-[#1F513B] mt-2 tabular-nums">
                {formatUsd(principalAvoided)}
              </dd>
            </div>
            <div className="p-5 sm:border-r border-[#D6D1C7]">
              <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#5C5852]">
                10-Year Loan Interest Saved ({loanApr.toFixed(1)}%)
              </dt>
              <dd className="font-mono text-3xl font-semibold text-[#181817] mt-2 tabular-nums">
                {formatUsd(interestSaved10Yr)}
              </dd>
            </div>
            <div className="p-5 bg-[#EFF4F1]/55">
              <dt className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#1F513B]">
                Net Repayment Saved vs. Full Gap
              </dt>
              <dd className="font-mono text-3xl font-semibold text-[#1F513B] mt-2 tabular-nums">
                {formatUsd(netRepaymentSaved)}
              </dd>
            </div>
          </dl>

          {/* Editorial Stacked Comparison Bar (Pure CSS/SVG) */}
          <div className="border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px] p-6 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]">
                10-Year Total Repayment Comparison
              </h3>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-[#5C5852]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 bg-[#181817]" /> Principal
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 bg-[#C83E2B]" /> 10-Yr Interest
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 bg-[#1F513B]" /> Saved via SkillCheck
                </span>
              </div>
            </div>

            <div className="space-y-4">
              {/* Row 1: Without */}
              <div className="space-y-1.5">
                <div className="flex justify-between font-mono text-[11.5px]">
                  <span className="text-[#181817]">Without Verified Skill Offset</span>
                  <span className="font-semibold text-[#181817] tabular-nums">
                    {formatUsd(repaymentWithoutOffset)}
                  </span>
                </div>
                <svg className="w-full h-7 block" role="img" aria-label="Repayment without skill offset">
                  <rect
                    x="0"
                    y="0"
                    width={`${withoutPrincipalPct}%`}
                    height="28"
                    fill="#181817"
                  />
                  <rect
                    x={`${withoutPrincipalPct}%`}
                    y="0"
                    width={`${withoutInterestPct}%`}
                    height="28"
                    fill="#C83E2B"
                  />
                </svg>
              </div>

              {/* Row 2: With */}
              <div className="space-y-1.5">
                <div className="flex justify-between font-mono text-[11.5px]">
                  <span className="text-[#181817]">With SkillCheck Campus Roles</span>
                  <span className="font-semibold text-[#1F513B] tabular-nums">
                    {formatUsd(repaymentWithOffset)}
                  </span>
                </div>
                <svg className="w-full h-7 block" role="img" aria-label="Repayment with SkillCheck campus roles">
                  <rect x="0" y="0" width="100%" height="28" fill="#D6D1C7" />
                  <rect
                    x="0"
                    y="0"
                    width={`${withPrincipalPct}%`}
                    height="28"
                    fill="#181817"
                  />
                  <rect
                    x={`${withPrincipalPct}%`}
                    y="0"
                    width={`${withInterestPct}%`}
                    height="28"
                    fill="#C83E2B"
                  />
                  <rect
                    x={`${Math.min(100, withPrincipalPct + withInterestPct)}%`}
                    y="0"
                    width={`${savedPct}%`}
                    height="28"
                    fill="#1F513B"
                  />
                </svg>
              </div>
            </div>
          </div>

          {/* Zero-Cost Open Learning Path */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#5C5852]">
                Zero-Cost Open Learning Path
              </h3>
              <span className="font-mono text-[10.5px] text-[#5C5852]">
                Matched to unverified domains
              </span>
            </div>

            <div className="divide-y divide-[#D6D1C7] border border-[#D6D1C7] bg-[#FBFAF6] rounded-[3px]">
              {learningPath.map((item) => (
                <div
                  key={item.domain}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#C83E2B]">
                      {item.domain} · Free
                    </p>
                    <p className="text-[14px] font-medium text-[#181817] mt-0.5">
                      {item.freeResourceTitle}
                    </p>
                    <p className="text-[12px] text-[#5C5852]">{item.freeResourceProvider}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <a
                      href={item.freeResourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[12px] font-medium text-[#181817] underline underline-offset-4 hover:text-[#C83E2B]"
                    >
                      Open Guide
                    </a>
                    <Link
                      to={`/workspace?domain=${encodeURIComponent(item.domain)}`}
                      className="px-3 py-1.5 text-[11.5px] font-medium border border-[#D6D1C7] bg-[#F6F4EF] text-[#181817] rounded-[2px] hover:border-[#181817] whitespace-nowrap"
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
