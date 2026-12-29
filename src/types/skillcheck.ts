import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'student' | 'club_lead';
export type UserDivision = 'high_school' | 'college_plus';
export type ChallengeDifficulty = 'Foundational' | 'Intermediate' | 'Advanced';
export type AttestationMode = 'INTEL_TDX_ENCLAVE' | 'LOCAL_CRYPTO_SANDBOX';
export type SubmissionStatus = 'draft' | 'evaluated' | 'attested';

export type TelemetryEventType = 'start' | 'edit' | 'test_run' | 'paste' | 'submit';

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
  role: UserRole;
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
  description: string;
  passed: boolean;
  expected: string;
  actual: string;
  error?: string;
}

export interface ChallengeTestSummary {
  passed: number;
  total: number;
  results: TestCaseResult[];
  runtimeError?: string;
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
  finalCode: string;
  explanationText: string;
  telemetry: ProcessTelemetry;
  score: number;
  status: SubmissionStatus;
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
  challengeTitle: string;
  domain: string;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  attestationMode: AttestationMode;
  enclaveProvider: string;
  codeHashSha256: string;
  telemetryHashSha256: string;
  attestationQuote: string;
  signatureHex: string;
  publicKeyPem: string;
  issuedAt: string;
}

export interface CommunityOpportunity {
  id: string;
  title: string;
  orgName: string;
  type: string;
  requiredDomain: string;
  minScore: number;
  estimatedStipendOrRoi: string;
  locationType: string;
  description: string;
}

export type JudgePreviewProfile = {
  uid: string;
  displayName: string;
  subtitle: string;
  institution: string;
  role: UserRole;
  division: UserDivision;
  isJudgePreview: true;
};

export interface TeeEvaluateRequest {
  challengeId: string;
  challengeTitle: string;
  domain: string;
  finalCode: string;
  explanationText: string;
  testSummary: {
    passed: number;
    total: number;
  };
  telemetry: ProcessTelemetry;
}

export interface TeeEvaluateResponse {
  status: string;
  challengeId: string;
  challengeTitle?: string;
  domain?: string;
  receivedAt: string;
  attestationMode: AttestationMode;
  testSummary?: {
    passed: number;
    total: number;
  };
  estimatedScore?: number;
  note: string;
}

export interface LocalSubmissionRecord {
  id: string;
  challengeId: string;
  challengeTitle: string;
  domain: string;
  finalCode: string;
  explanationText: string;
  testSummary: { passed: number; total: number };
  telemetry: ProcessTelemetry;
  codeHashSha256: string;
  telemetryHashSha256: string;
  pastedChars: number;
  score: number;
  status: SubmissionStatus;
  persistedTo: 'firestore' | 'local_preview';
  backendResponse: TeeEvaluateResponse;
  submittedAt: string;
}
