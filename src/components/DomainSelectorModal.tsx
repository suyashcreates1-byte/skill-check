import { useState } from 'react';
import { useSession } from '../context/SessionContext';
import { DOMAIN_CATALOG, type SkillDomain } from '../types/skillcheck';

export function DomainSelectorModal() {
  const { domainOnboardingNeeded, domainUpdating, selectDomain } = useSession();
  const [hovered, setHovered] = useState<SkillDomain | null>(null);

  if (!domainOnboardingNeeded) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#181817]/55 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="domain-gate-title"
    >
      <div className="w-full max-w-[780px] bg-[#F6F4EF] border border-[#181817] rounded-[3px] p-6 sm:p-10 space-y-6">
        <header className="space-y-2 pb-5 border-b border-[#D6D1C7]">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#C83E2B]">
            First-Time Setup · Track Calibration
          </p>
          <h2 id="domain-gate-title" className="font-display text-3xl sm:text-4xl text-[#181817]">
            Select your primary skill domain
          </h2>
          <p className="text-[14px] text-[#5C5852] max-w-[60ch]">
            SkillCheck adapts your workspace tasks, roadmaps, and opportunity matches strictly to your selected field so disciplines never mix. You can switch anytime from the top bar.
          </p>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {DOMAIN_CATALOG.map((domain) => {
            const active = hovered === domain.id;
            return (
              <button
                key={domain.id}
                type="button"
                disabled={domainUpdating}
                onMouseEnter={() => setHovered(domain.id)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => void selectDomain(domain.id)}
                className={`text-left p-5 border rounded-[3px] transition-colors cursor-pointer disabled:opacity-60 ${
                  active
                    ? 'border-[#181817] bg-[#ECE8DF]'
                    : 'border-[#D6D1C7] bg-[#FBFAF6] hover:border-[#181817]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-2xl text-[#181817]">{domain.label}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#1F513B] border border-[#1F513B]/40 px-2 py-0.5 rounded-[2px]">
                    {domain.checkModeSummary.includes('Code') ? 'Code' : 'Case'}
                  </span>
                </div>
                <p className="text-[13px] font-medium text-[#181817] mt-1.5">{domain.tagline}</p>
                <p className="text-[12px] text-[#5C5852] mt-1.5 leading-relaxed">
                  {domain.focusAreas}
                </p>
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#C83E2B] mt-3">
                  Select {domain.label} →
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
