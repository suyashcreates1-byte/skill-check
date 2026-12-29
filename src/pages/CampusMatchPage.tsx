import { useMemo, useState } from 'react';
import { useSession } from '../context/SessionContext';

export function CampusMatchPage() {
  const { opportunities, opportunitiesSource, catalogLoading } = useSession();
  const [domainFilter, setDomainFilter] = useState<string>('All');

  const domains = useMemo(() => {
    const unique = new Set(opportunities.map((o) => o.requiredDomain));
    return ['All', ...Array.from(unique)];
  }, [opportunities]);

  const filtered = useMemo(() => {
    if (domainFilter === 'All') return opportunities;
    return opportunities.filter((o) => o.requiredDomain === domainFilter);
  }, [opportunities, domainFilter]);

  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12">
      <div className="pb-6 border-b border-[#D6D1C7] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
            Verified Opportunity Ledger · Scaffold
          </p>
          <h1 className="font-display text-4xl text-[#181817] mt-1.5">
            Campus &amp; Community Match
          </h1>
        </div>
        <p className="font-mono text-[11px] text-[#5C5852]">
          {opportunities.length} Roles Indexed ·{' '}
          {opportunitiesSource === 'firestore' ? 'Firestore Live' : 'Seed Preview'}
        </p>
      </div>

      {/* Domain filter bar */}
      <div className="py-5 border-b border-[#D6D1C7] flex flex-wrap items-center gap-2">
        {domains.map((domain) => {
          const active = domainFilter === domain;
          return (
            <button
              key={domain}
              type="button"
              onClick={() => setDomainFilter(domain)}
              className={`px-3 py-1.5 text-[12px] font-medium rounded-[2px] border transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#181817] text-[#F6F4EF] border-[#181817]'
                  : 'bg-transparent text-[#5C5852] border-[#D6D1C7] hover:text-[#181817] hover:border-[#181817]'
              }`}
            >
              {domain}
            </button>
          );
        })}
      </div>

      {/* Editorial Table / Ledger */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#D6D1C7] font-mono text-[10px] uppercase tracking-[0.12em] text-[#5C5852]">
              <th className="py-3.5 pr-6 font-medium">Role &amp; Organization</th>
              <th className="py-3.5 pr-6 font-medium">Track</th>
              <th className="py-3.5 pr-6 font-medium">Domain</th>
              <th className="py-3.5 pr-6 font-medium text-right">Min Score</th>
              <th className="py-3.5 font-medium">Stipend / ROI</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D6D1C7] text-[13.5px]">
            {catalogLoading && opportunities.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-[#5C5852]">
                  Loading community opportunities…
                </td>
              </tr>
            ) : (
              filtered.map((opp) => (
                <tr key={opp.id} className="align-top hover:bg-[#ECE8DF]/45 transition-colors">
                  <td className="py-5 pr-6 max-w-[400px]">
                    <p className="font-display text-[21px] leading-snug text-[#181817]">
                      {opp.title}
                    </p>
                    <p className="text-[12.5px] text-[#5C5852] mt-1">
                      {opp.orgName} · {opp.locationType}
                    </p>
                    <p className="text-[13px] leading-[1.6] text-[#5C5852] mt-2">
                      {opp.description}
                    </p>
                  </td>
                  <td className="py-5 pr-6 font-mono text-[12px] text-[#181817] whitespace-nowrap">
                    {opp.type}
                  </td>
                  <td className="py-5 pr-6 text-[13px] text-[#5C5852] whitespace-nowrap">
                    {opp.requiredDomain}
                  </td>
                  <td className="py-5 pr-6 font-mono text-[13px] font-semibold text-[#181817] text-right tabular-nums whitespace-nowrap">
                    {opp.minScore}+
                  </td>
                  <td className="py-5 font-mono text-[12px] text-[#1F513B] whitespace-nowrap">
                    {opp.estimatedStipendOrRoi}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-6 font-mono text-[11px] text-[#5C5852]">
        Receipt-based unlocking and the Zero-Leak Share modal connect to this table in the next milestone.
      </p>
    </div>
  );
}
