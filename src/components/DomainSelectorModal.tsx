import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { DOMAIN_CATALOG, type SkillDomain } from '../types/skillcheck';

export function DomainSelectorModal() {
  const { domainOnboardingNeeded, domainUpdating, selectDomain } = useSession();
  const [hovered, setHovered] = useState<SkillDomain | null>(null);

  if (!domainOnboardingNeeded) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="domain-gate-title"
    >
      <div className="w-full max-w-[780px] bg-[#111318]/95 backdrop-blur-md border border-white/[0.12] rounded-[12px] p-6 sm:p-10 space-y-6">
        <header className="space-y-2 pb-5 border-b border-white/[0.08]">
          <p className="text-[12px] font-medium text-[#C6FF4D]">
            Track Calibration
          </p>
          <h2
            id="domain-gate-title"
            className="text-3xl sm:text-4xl font-semibold tracking-[-0.025em] text-[#F5F5F5]"
          >
            Select your primary discipline
          </h2>
          <p className="text-[14px] text-[#A4A8B0] max-w-[60ch] leading-relaxed">
            Your workspace tasks, role roadmaps, and opportunity matches adapt strictly to the field you choose. You can switch anytime from the top bar.
          </p>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {DOMAIN_CATALOG.map((domain) => {
            const active = hovered === domain.id;
            const isCode = domain.checkModeSummary.includes('Code');
            return (
              <button
                key={domain.id}
                type="button"
                disabled={domainUpdating}
                onMouseEnter={() => setHovered(domain.id)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => void selectDomain(domain.id)}
                className={`text-left p-5 border rounded-[10px] transition-colors duration-150 cursor-pointer disabled:opacity-60 ${
                  active
                    ? 'border-[#C6FF4D]/50 bg-[#171A21]'
                    : 'border-white/[0.08] bg-[#0C0E12]/90 hover:border-white/[0.22]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xl font-semibold tracking-[-0.02em] text-[#F5F5F5]">
                    {domain.label}
                  </span>
                  <span className="font-mono text-[10.5px] font-medium text-[#A4A8B0]">
                    {isCode ? 'Code Track' : 'Case Track'}
                  </span>
                </div>
                <p className="text-[13px] font-medium text-[#F5F5F5]/90 mt-2">
                  {domain.tagline}
                </p>
                <p className="text-[12.5px] text-[#A4A8B0] mt-1.5 leading-relaxed">
                  {domain.focusAreas}
                </p>
                <p className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#C6FF4D] mt-4">
                  <span>Continue with {domain.label}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
