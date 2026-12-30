import type { Timestamp } from 'firebase/firestore';

export type SkillDomain = 'Technology' | 'Biology' | 'Commerce' | 'Arts';
export type CheckType = 'code_and_video' | 'case_and_video';
export type UserRole = 'student' | 'reviewer';
export type StoredUserRole = UserRole | 'club_lead';
export type UserDivision = 'high_school' | 'college_plus';
export type ChallengeDifficulty = 'Foundational' | 'Intermediate' | 'Advanced';
export type AttestationMode = 'SERVER_SIGNED' | 'INTEL_TDX_ENCLAVE' | 'LOCAL_CRYPTO_SANDBOX';
export type TestExecutionMode = 'SELF_RUN_UNVERIFIED' | 'RUBRIC_GRADED';
export type SubmissionStatus = 'draft' | 'evaluated' | 'attested';
export type ApplicationStatus =
  | 'pending_human_review'
  | 'approved'
  | 'revision_requested'
  | 'rejected';

export type TelemetryEventType = 'start' | 'edit' | 'test_run' | 'paste' | 'submit';

export const SKILL_DOMAINS: SkillDomain[] = ['Technology', 'Biology', 'Commerce', 'Arts'];

export interface DomainMeta {
  id: SkillDomain;
  label: string;
  tagline: string;
  focusAreas: string;
  checkModeSummary: string;
}

export const DOMAIN_CATALOG: DomainMeta[] = [
  {
    id: 'Technology',
    label: 'Technology',
    tagline: 'AI / ML, Software Engineering, Data Systems',
    focusAreas: 'Vector math, async systems, testing, data pipelines',
    checkModeSummary: 'Code + Video Defense',
  },
  {
    id: 'Biology',
    label: 'Biology',
    tagline: 'Bioinformatics, Computational Biology',
    focusAreas: 'Sequence parsing, GC-content, variant filtering, reproducibility',
    checkModeSummary: 'Code + Video Defense',
  },
  {
    id: 'Commerce',
    label: 'Commerce',
    tagline: 'HR, Business Development, Strategy',
    focusAreas: 'Market briefs, B2B pilots, hiring scorecards, ROI framing',
    checkModeSummary: 'Case Brief + Video Defense',
  },
  {
    id: 'Arts',
    label: 'Arts',
    tagline: 'Product / UX Design, Creative Strategy',
    focusAreas: 'Flow audits, usability triage, prioritization, accessibility',
    checkModeSummary: 'Design Critique + Video Defense',
  },
];

export interface TelemetryMilestone {
  timestampSec: number;
  eventType: TelemetryEventType;
  testsPassed: number;
  totalTests: number;
  summary: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  role: StoredUserRole;
  selectedDomain?: SkillDomain;
  division: UserDivision;
  institution: string;
  createdAt: Timestamp | string;
}

export interface TestCase {
  name: string;
  description: string;
  assertionCode: string;
}

export interface TestCaseResult {
  name: string;
  description?: string;
  passed: boolean;
  expected: string;
  actual: string;
  error?: string;
}

export interface ChallengeTestSummary {
  passed: number;
  total: number;
  executionMs?: number;
  results: TestCaseResult[];
  runtimeError?: string;
  selfRunUnverified?: boolean;
}

export interface RoadmapMilestone {
  stage: 'Foundations' | 'Applied' | 'Job-Ready';
  title: string;
  outcome: string;
  estimatedHours: number;
}

export interface RubricCriterion {
  criterion: string;
  maxPoints: number;
  guidance: string;
}

export interface Curriculum {
  id: string;
  slug: string;
  title: string;
  roleTitle: string;
  domain: SkillDomain;
  checkType: CheckType;
  difficulty: ChallengeDifficulty;
  estimatedMinutes: number;
  industrySkills: string[];
  roadmap: RoadmapMilestone[];
  taskBrief: string;
  starterCode?: string;
  testCases?: TestCase[];
  caseTemplate?: string;
  rubric: RubricCriterion[];
  isAiGenerated?: boolean;
  createdByUid?: string;
  createdAt?: string;
}

export interface Challenge {
  id: string;
  slug: string;
  title: string;
  domain: string;
  difficulty: ChallengeDifficulty;
  estimatedMinutes: number;
  brokenDescription: string;
  starterCode: string;
  testCases: TestCase[];
  createdByUid?: string;
}

export interface ProcessTelemetry {
  editCount: number;
  pasteEvents: number;
  testRuns: number;
  elapsedSeconds: number;
  milestones: TelemetryMilestone[];
}

export interface Submission {
  id?: string;
  uid: string;
  challengeId: string;
  challengeTitle: string;
  domain?: SkillDomain | string;
  checkType?: CheckType;
  finalCode: string;
  explanationText: string;
  curveballQuestion?: string;
  telemetry: ProcessTelemetry;
  score: number;
  status: SubmissionStatus;
  videoEvidenceId?: string;
  createdAt: Timestamp | string;
}

export interface ScoreBreakdown {
  correctness: number;
  processIntegrity: number;
  reasoning: number;
}

export interface SkillReceipt {
  id?: string;
  serialNumber: string;
  uid: string;
  studentName: string;
  challengeId: string;
  challengeTitle: string;
  domain: string;
  checkType?: CheckType;
  testExecutionMode?: TestExecutionMode;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  attestationMode: AttestationMode;
  enclaveProvider: string;
  codeHashSha256: string;
  telemetryHashSha256: string;
  explanationHashSha256: string;
  explanationText?: string;
  curveballQuestion?: string;
  curveballHashSha256?: string;
  rubricSummary?: string;
  videoHashSha256?: string;
  videoEvidenceId?: string;
  videoReviewedByApi?: boolean;
  apiVideoSummary?: string;
  videoAlignmentScore?: number | null;
  attestationQuote: string;
  signatureHex: string;
  publicKeyPem: string;
  issuedAt: string;
  processMilestones?: TelemetryMilestone[];
  pasteEvents?: number;
}

export interface EvidenceVideoMetadata {
  id?: string;
  uid: string;
  receiptId: string;
  mimeType: string;
  byteLength: number;
  durationSec: number;
  chunkCount: number;
  videoHashSha256: string;
  createdAt: Timestamp | string;
}

export interface CommunityOpportunity {
  id: string;
  title: string;
  orgName: string;
  type: string;
  requiredDomain: string;
  track?: SkillDomain;
  minScore: number;
  estimatedStipendOrRoi: string;
  locationType: string;
  description: string;
  createdByUid?: string;
}

export interface ApplicationRecord {
  id: string;
  applicantUid: string;
  applicantName: string;
  applicantEmail: string;
  opportunityId: string;
  opportunityTitle: string;
  receiptId: string;
  receiptScore: number;
  receiptAttestationMode: AttestationMode;
  videoEvidenceId: string;
  explanationText: string;
  applicantNote: string;
  status: ApplicationStatus;
  reviewerUid: string;
  reviewerName: string;
  humanRubricNotes: string;
  createdAt: Timestamp | string;
  reviewedAt: Timestamp | string | null;
}

export interface AttachedVideoEvidence {
  blob: Blob;
  previewUrl: string;
  mimeType: string;
  byteLength: number;
  durationSec: number;
  base64Data: string;
  videoHashSha256: string;
  source: 'webcam' | 'screen' | 'upload';
}

export interface TeeEvaluateRequest {
  challengeId: string;
  challengeTitle: string;
  domain: string;
  checkType?: CheckType;
  studentName: string;
  finalCode: string;
  explanationText: string;
  taskBrief?: string;
  rubric?: RubricCriterion[];
  curveballQuestion?: string;
  testSummary: {
    passed: number;
    total: number;
  };
  telemetry: ProcessTelemetry;
  videoEvidenceId?: string;
  videoBase64?: string;
  videoMimeType?: string;
}

export interface TeeEvaluateResponse {
  receipt: SkillReceipt;
  canonicalPayload: string;
  gradingNotes: {
    correctness: string;
    processIntegrity: string;
    reasoning: string;
  };
  rubricSummary?: string;
  videoEvaluation: {
    videoReviewedByApi: boolean;
    apiVideoSummary: string;
    alignmentScore: number | null;
  };
  sourceRetained: false;
}
