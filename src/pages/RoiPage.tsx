const ROI_DIMENSIONS = [
  {
    index: '01',
    label: 'Division & Program Track',
    detail: 'Compare high school dual-enrollment, undergraduate CS, and community bootcamp pathways.',
  },
  {
    index: '02',
    label: 'Verified Credential Count',
    detail: 'Model how attested receipts reduce screening cycles for paid lab assistantships and tutoring roles.',
  },
  {
    index: '03',
    label: 'Hours & Stipend Horizon',
    detail: 'Project annual campus stipend offset against tuition and textbook expenditures.',
  },
];

export function RoiPage() {
  return (
    <div className="max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-12">
      <div className="pb-6 border-b border-[#D6D1C7]">
        <p className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#5C5852]">
          Modeling Sheet · Scaffold
        </p>
        <h1 className="font-display text-4xl text-[#181817] mt-1.5">
          Skill-to-Education ROI
        </h1>
        <p className="text-[14px] text-[#5C5852] mt-2 max-w-[65ch]">
          This sheet is scaffolded for the interactive Skill-to-Education ROI calculator, linking verified challenge scores directly to campus stipends, club fellowships, and peer-tutoring income.
        </p>
      </div>

      <div className="divide-y divide-[#D6D1C7] border-b border-[#D6D1C7]">
        {ROI_DIMENSIONS.map((row) => (
          <div
            key={row.index}
            className="grid grid-cols-1 md:grid-cols-12 gap-4 py-7 items-baseline"
          >
            <div className="md:col-span-2 font-mono text-sm text-[#C83E2B] tabular-nums">
              {row.index}
            </div>
            <div className="md:col-span-4 font-display text-2xl text-[#181817]">
              {row.label}
            </div>
            <div className="md:col-span-6 text-[14px] leading-[1.65] text-[#5C5852]">
              {row.detail}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
