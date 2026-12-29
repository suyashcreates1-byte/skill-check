import type { CommunityOpportunity, Curriculum } from '../types/skillcheck';

export const FLAGSHIP_CURRICULA: Omit<Curriculum, 'createdByUid'>[] = [
  {
    id: 'curriculum-tech-ml',
    slug: 'ai-ml-cosine-similarity',
    title: 'Implement Safe Cosine Similarity & Feature Preprocessing',
    roleTitle: 'AI / ML Engineer',
    domain: 'Technology',
    checkType: 'code_and_video',
    difficulty: 'Intermediate',
    estimatedMinutes: 8,
    industrySkills: [
      'Vector Normalization',
      'Numerical Stability (Zero-Vector & NaN Guards)',
      'Embedding Retrieval Diagnostics',
      'Production Python/JS Preprocessing',
    ],
    roadmap: [
      {
        stage: 'Foundations',
        title: 'Linear Algebra & Vector Geometry',
        outcome: 'Explain dot products, L2 norms, and cosine distance trade-offs versus Euclidean distance.',
        estimatedHours: 6,
      },
      {
        stage: 'Applied',
        title: 'Retrieval Ranking & Edge-Case Guards',
        outcome: 'Normalize uneven embedding arrays, guard zero-length vectors, and rank top-K matches safely.',
        estimatedHours: 10,
      },
      {
        stage: 'Job-Ready',
        title: 'Model Evaluation & Defense Walkthrough',
        outcome: 'Justify preprocessing assumptions and answer a live defense question on failure modes.',
        estimatedHours: 8,
      },
    ],
    taskBrief:
      'Your retrieval service crashes with NaN scores when comparing sparse user-query vectors against cached document embeddings. Implement cosineSimilarity(vecA, vecB) so it safely returns a float in [-1, 1], handles zero-magnitude vectors by returning 0, rejects mismatched dimensions cleanly by throwing an Error, and skips NaN/non-finite entries or throws on invalid lengths.',
    starterCode: `export function cosineSimilarity(vecA, vecB) {
  // BUG: missing dimension guard, zero-vector guard, and non-finite validation
  let dot = 0;
  let magA = 0;
  let magB = 0;

  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    magA += vecA[i] * vecA[i];
    magB += vecB[i] * vecB[i];
  }

  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}`,
    testCases: [
      {
        name: 'Computes accurate similarity for identical and orthogonal vectors',
        description: 'Identical non-zero vectors return 1; orthogonal vectors return 0.',
        assertionCode: 'assert.ok(Math.abs(cosineSimilarity([3, 4], [3, 4]) - 1) < 1e-6);',
      },
      {
        name: 'Handles zero-magnitude vector without NaN',
        description: 'Returns 0 cleanly when either input vector has zero magnitude.',
        assertionCode: 'assert.equal(cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);',
      },
      {
        name: 'Throws explicit error on mismatched dimensions or empty vectors',
        description: 'Fails fast instead of silently producing NaN when vector lengths differ.',
        assertionCode: 'assert.throws(() => cosineSimilarity([1, 2], [1, 2, 3]));',
      },
    ],
    rubric: [
      {
        criterion: 'Mathematical Accuracy',
        maxPoints: 25,
        guidance: 'Produces accurate cosine similarity across identical, opposite, and orthogonal vectors.',
      },
      {
        criterion: 'Zero-Vector & Dimension Safety',
        maxPoints: 25,
        guidance: 'Guards zero-magnitude inputs and rejects mismatched/empty dimensions cleanly.',
      },
      {
        criterion: 'Iterative Verification Process',
        maxPoints: 25,
        guidance: 'Demonstrates authentic editing, testing, and debugging without blind paste bursts.',
      },
      {
        criterion: 'Spoken Defense Clarity',
        maxPoints: 25,
        guidance: 'Clearly answers the follow-up defense question in the recorded walkthrough.',
      },
    ],
  },
  {
    id: 'curriculum-bio-seq',
    slug: 'bioinformatics-gc-mutation-filter',
    title: 'Parse Sequence Reads for GC-Content & Variant Filtering',
    roleTitle: 'Bioinformatics Analyst',
    domain: 'Biology',
    checkType: 'code_and_video',
    difficulty: 'Intermediate',
    estimatedMinutes: 8,
    industrySkills: [
      'FASTA/Read Quality Control',
      'GC-Content Calculation',
      'Mutation & Quality Threshold Filtering',
      'Case-Insensitive Sequence Normalization',
    ],
    roadmap: [
      {
        stage: 'Foundations',
        title: 'Nucleotide Encoding & QC Metrics',
        outcome: 'Interpret A/T/C/G ambiguity codes, GC-content ratios, and Phred-style quality scores.',
        estimatedHours: 6,
      },
      {
        stage: 'Applied',
        title: 'Automated Sequence Screening Pipeline',
        outcome: 'Normalize raw reads, exclude low-quality or ambiguous entries, and flag GC anomalies.',
        estimatedHours: 10,
      },
      {
        stage: 'Job-Ready',
        title: 'Reproducible Lab Reporting',
        outcome: 'Defend filtering thresholds and explain biological implications of dropped reads.',
        estimatedHours: 8,
      },
    ],
    taskBrief:
      'A wet-lab amplicon export mixes lowercase bases, ambiguous N characters, and low-quality reads. Implement analyzeSequences(records, minGcRatio = 0.4) that accepts [{ id, sequence, quality }] and returns only valid reads where quality >= 25 and computed GC ratio (excluding N/non-ATCG bases) meets minGcRatio. Each returned item must include { id, gcContent, hasStopCodon } rounded to 2 decimal places (gcContent in 0..1) and sorted by gcContent descending.',
    starterCode: `export function analyzeSequences(records, minGcRatio = 0.4) {
  // BUG: does not normalize case, ignores N bases in denominator, skips quality filter, and leaves unsorted
  return records.map((rec) => {
    const seq = rec.sequence || '';
    const gcCount = (seq.match(/[GC]/g) || []).length;
    const gcContent = seq.length ? gcCount / seq.length : 0;
    return {
      id: rec.id,
      gcContent,
      hasStopCodon: seq.includes('TAA') || seq.includes('TAG') || seq.includes('TGA'),
    };
  });
}`,
    testCases: [
      {
        name: 'Normalizes case and excludes ambiguous N bases from GC ratio',
        description: 'Computes GC% only over valid A/T/C/G nucleotides regardless of lowercase input.',
        assertionCode: 'assert.equal(out[0].gcContent, 0.5);',
      },
      {
        name: 'Filters out low-quality (<25) and low-GC reads',
        description: 'Drops reads failing quality >= 25 or gcContent < minGcRatio.',
        assertionCode: 'assert.equal(out.length, 2);',
      },
      {
        name: 'Sorts passing reads by GC content descending and detects stop codons',
        description: 'Flags TAA/TAG/TGA accurately on normalized sequences and orders highest GC first.',
        assertionCode: 'assert.ok(out[0].gcContent >= out[1].gcContent);',
      },
    ],
    rubric: [
      {
        criterion: 'Sequence Normalization Accuracy',
        maxPoints: 25,
        guidance: 'Properly uppercases input and ignores ambiguous N bases when computing GC ratio.',
      },
      {
        criterion: 'Quality & Threshold Filtering',
        maxPoints: 25,
        guidance: 'Filters quality >= 25 and minGcRatio while flagging stop codons accurately.',
      },
      {
        criterion: 'Pipeline Process Integrity',
        maxPoints: 25,
        guidance: 'Shows iterative testing and inspection across edge cases.',
      },
      {
        criterion: 'Scientific Defense Clarity',
        maxPoints: 25,
        guidance: 'Clearly defends filtering choices and biological trade-offs on video.',
      },
    ],
  },
  {
    id: 'curriculum-commerce-bd',
    slug: 'commerce-b2b-pilot-and-hiring-plan',
    title: 'Draft a 90-Day B2B Pilot & Hiring Plan',
    roleTitle: 'HR / Business Development Strategist',
    domain: 'Commerce',
    checkType: 'case_and_video',
    difficulty: 'Intermediate',
    estimatedMinutes: 12,
    industrySkills: [
      'ICP Definition & Outbound Sequencing',
      'Pilot Scoping & Success Metrics',
      'Structured Hiring Scorecards',
      'Executive Memo Clarity',
    ],
    roadmap: [
      {
        stage: 'Foundations',
        title: 'Market Diagnosis & Customer Segmentation',
        outcome: 'Pinpoint buyer pain points, decision-makers, and realistic pilot budgets.',
        estimatedHours: 5,
      },
      {
        stage: 'Applied',
        title: 'Outbound Plan, Pricing & First-Hire Scorecard',
        outcome: 'Connect outreach targets directly to conversion assumptions and hiring milestones.',
        estimatedHours: 9,
      },
      {
        stage: 'Job-Ready',
        title: 'Stakeholder Defense & Objection Handling',
        outcome: 'Answer a targeted follow-up question on unit economics and risk mitigation.',
        estimatedHours: 6,
      },
    ],
    taskBrief:
      'Brief: You are joining "MedBridge Scheduling," a 6-person B2B SaaS startup reducing missed clinic appointments by 18%. They have $120K in runway reserved for GTM this quarter and 2 pilot clinics. Draft a crisp, structured 90-day plan covering: (1) Target ICP & 3-touch B2B outreach plan to close 6 paid pilots, (2) First GTM hire profile + 3 interview scorecard criteria (avoiding resume pedigree bias), (3) Concrete KPI milestones for Days 30/60/90, and (4) Top 2 commercial risks with mitigations.',
    caseTemplate: `1. Target ICP & 3-Touch B2B Outreach Plan
- Ideal Customer Profile (clinic size, buyer persona, trigger event):
- Touch 1 / Touch 2 / Touch 3 messaging angle & expected conversion:

2. First GTM Hire & Bias-Resistant Scorecard
- Role title & why now:
- 3 observable skill criteria (work-sample based, not school/title pedigree):

3. 30 / 60 / 90-Day Milestones & KPIs
- Day 30:
- Day 60:
- Day 90:

4. Top 2 Commercial Risks & Mitigations
- Risk 1:
- Risk 2:`,
    rubric: [
      {
        criterion: 'ICP Specificity & Outreach Feasibility',
        maxPoints: 25,
        guidance: 'Defines a realistic buyer persona and concrete, testable multi-touch outbound plan.',
      },
      {
        criterion: 'Bias-Resistant Hiring Scorecard',
        maxPoints: 25,
        guidance: 'Replaces generic pedigree markers with observable, structured work-sample criteria.',
      },
      {
        criterion: 'Measurable 30/60/90 Execution',
        maxPoints: 25,
        guidance: 'Quantifies realistic pipeline, conversion, and retention goals within the $120K budget.',
      },
      {
        criterion: 'Risk Awareness & Defense Readiness',
        maxPoints: 25,
        guidance: 'Identifies credible failure modes (e.g. HIPAA procurement, churn) with actionable mitigations.',
      },
    ],
  },
  {
    id: 'curriculum-arts-ux',
    slug: 'arts-ux-onboarding-flow-audit',
    title: 'Audit a Broken Onboarding Flow & Prioritize 3 Fixes',
    roleTitle: 'Product / UX Strategist',
    domain: 'Arts',
    checkType: 'case_and_video',
    difficulty: 'Intermediate',
    estimatedMinutes: 12,
    industrySkills: [
      'Heuristic Usability Auditing',
      'Information Architecture & Copywriting',
      'Accessibility (WCAG Contrast & Focus)',
      'Impact-vs-Effort Prioritization',
    ],
    roadmap: [
      {
        stage: 'Foundations',
        title: 'Cognitive Load & Interaction Heuristics',
        outcome: 'Diagnose friction points, ambiguous labels, and error-recovery failures in user flows.',
        estimatedHours: 5,
      },
      {
        stage: 'Applied',
        title: 'Prioritized Critique & Accessibility Remediation',
        outcome: 'Translate observations into concrete wire-level changes with measurable drop-off hypotheses.',
        estimatedHours: 9,
      },
      {
        stage: 'Job-Ready',
        title: 'Design Rationale & Trade-Off Defense',
        outcome: 'Defend why your top fix ships first under tight engineering constraints.',
        estimatedHours: 6,
      },
    ],
    taskBrief:
      'Brief: A local transit pass app sees 62% of first-time riders drop off during signup. Flow today: (Step 1) Forces full street address + account password before showing fare prices. (Step 2) Displays 7 pale-gray pill tags for rider discounts with no explanation of eligibility. (Step 3) Clicking "Continue" silently reloads the form if phone format omits dashes, clearing typed fields. Write a focused UX critique with exactly 3 prioritized fixes, explaining user impact, accessibility/copy improvements, and how you will measure success.',
    caseTemplate: `Executive Diagnosis (2–3 sentences)
- Why 62% of riders abandon before reaching checkout:

Fix 01 (Highest Impact — Ship First)
- Problem observed:
- Proposed redesign & microcopy:
- Accessibility / usability rationale:
- Success metric:

Fix 02 (Medium-High Impact)
- Problem observed:
- Proposed redesign & microcopy:
- Accessibility / usability rationale:
- Success metric:

Fix 03 (Conversion & Trust Polish)
- Problem observed:
- Proposed redesign & microcopy:
- Accessibility / usability rationale:
- Success metric:`,
    rubric: [
      {
        criterion: 'Root-Cause Diagnostic Depth',
        maxPoints: 25,
        guidance: 'Accurately ties abandonment to premature friction, unclear options, and destructive errors.',
      },
      {
        criterion: 'Actionability & Microcopy Precision',
        maxPoints: 25,
        guidance: 'Specifies concrete UI changes, validation behavior, and plain-language copy.',
      },
      {
        criterion: 'Accessibility & Inclusive Design',
        maxPoints: 25,
        guidance: 'Addresses contrast, clear eligibility cues, keyboard/error focus, and mobile ergonomics.',
      },
      {
        criterion: 'Prioritization & Measurable Metrics',
        maxPoints: 25,
        guidance: 'Orders fixes by impact-vs-effort with falsifiable conversion metrics.',
      },
    ],
  },
];

export const FLAGSHIP_OPPORTUNITIES: Omit<CommunityOpportunity, 'createdByUid'>[] = [
  {
    id: 'opp-tech-ml-fellow',
    title: 'Applied AI / Retrieval Engineering Fellow',
    orgName: 'Campus Systems & ML Collective',
    type: 'Paid Campus Lab Assistant',
    requiredDomain: 'Technology',
    track: 'Technology',
    minScore: 70,
    estimatedStipendOrRoi: '$22/hr · 10 hrs/week',
    locationType: 'Hybrid · Campus Lab',
    description:
      'Build evaluation harnesses and vector-search preprocessing pipelines for open-source campus research tools. Qualified via verified Technology Proof-of-Work transcript.',
  },
  {
    id: 'opp-bio-seq-analyst',
    title: 'Computational Biology QC Assistant',
    orgName: 'Undergraduate Genomics Core',
    type: 'Community Tech Clinic',
    requiredDomain: 'Biology',
    track: 'Biology',
    minScore: 70,
    estimatedStipendOrRoi: '$20/hr · 8 hrs/week',
    locationType: 'On-Site · Science Hall',
    description:
      'Maintain automated FASTA/amplicon quality-control scripts and help wet-lab fellows interpret GC anomalies before sequencing runs.',
  },
  {
    id: 'opp-commerce-bd-sprint',
    title: 'B2B Pilot & GTM Strategy Associate',
    orgName: 'University Venture Studio',
    type: 'Campus Engineering Club',
    requiredDomain: 'Commerce',
    track: 'Commerce',
    minScore: 68,
    estimatedStipendOrRoi: '$19/hr · Cohort Stipend',
    locationType: 'Hybrid · Innovation Hub',
    description:
      'Support two early-stage student startups with structured ICP outreach, pilot scoping, and bias-resistant first-hire scorecards.',
  },
  {
    id: 'opp-arts-ux-fellow',
    title: 'Product Design & Accessibility Fellow',
    orgName: 'Civic Design Studio',
    type: 'Hackathon Team',
    requiredDomain: 'Arts',
    track: 'Arts',
    minScore: 68,
    estimatedStipendOrRoi: '$18/hr · Project Grant',
    locationType: 'Remote / Hybrid',
    description:
      'Audit public-transit and student-portal onboarding flows, rewrite confusing microcopy, and lead WCAG usability testing sprints.',
  },
];
