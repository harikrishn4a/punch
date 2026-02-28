// ============================================
// Core Types — shared across extension and backend
// ============================================

export interface ProblemContext {
  title: string;
  titleSlug: string;
  difficulty: string;
  description: string;
  examples: string[];
  constraints: string[];
  topics: string[];
  hints: string[];
  relatedProblems: string[];
  url: string;
}

export interface CodeSnapshot {
  code: string;
  language: string;
  cursorLine: number | null;
  timestamp: number;
  event: 'init' | 'typing' | 'run' | 'submit' | 'lang_change' | 'result';
  testResult?: TestResult;
}

export interface TestResult {
  passed: boolean;
  output: string;
  expected: string;
  runtime?: string;
  memory?: string;
  error?: string;
  testCaseIndex?: number;
}

export type ContentMessage =
  | { type: 'PROBLEM_DETECTED'; payload: ProblemContext }
  | { type: 'CODE_UPDATE'; payload: CodeSnapshot }
  | { type: 'PAGE_CHANGED'; payload: { url: string } };

export type WSClientMessage =
  | { type: 'start_session'; problemContext: ProblemContext; currentCode: string }
  | { type: 'user_message'; content: string; timestamp: number }
  | { type: 'code_update'; code: string; language: string; event: CodeSnapshot['event']; testResult?: TestResult; timestamp: number }
  | { type: 'end_session' };

export type WSServerMessage =
  | { type: 'connected' }
  | { type: 'session_started'; sessionId: string; questionBankSummary: string }
  | { type: 'ai_message'; content: string; phase: InterviewPhase; timestamp: number; audio?: string }
  | { type: 'ai_thinking' }
  | { type: 'session_ended'; reportId: string }
  | { type: 'error'; message: string };

export type InterviewPhase = 'opening' | 'solving' | 'review' | 'ended';

export interface InterviewSession {
  id: string;
  problemTitleSlug: string;
  problemTitle: string;
  problemDifficulty: string;
  problemTopics: string[];
  phase: InterviewPhase;
  startedAt: number;
  transcript: TranscriptEntry[];
  codeSnapshots: CodeSnapshot[];
}

export interface TranscriptEntry {
  role: 'user' | 'ai';
  content: string;
  timestamp: number;
}

export interface InterviewReport {
  id: string;
  sessionId: string;
  problemTitle: string;
  problemTitleSlug: string;
  problemDifficulty: string;
  problemTopics: string[];
  createdAt: string;
  overallScore: number;
  dimensions: {
    problem_understanding: DimensionScore;
    approach_strategy: DimensionScore;
    communication: DimensionScore;
    code_quality: DimensionScore;
    technical_depth: DimensionScore;
    composure: DimensionScore;
  };
  strengths: string[];
  areasToImprove: string[];
  specificTips: string[];
  aiReadiness: {
    aiAllowedInterviews: 'ready' | 'needs_work' | 'not_ready';
    noAiInterviews: 'ready' | 'needs_work' | 'not_ready';
    reasoning: string;
  };
  nextPracticeRecommendation: string;
}

export interface DimensionScore {
  score: number;
  evidence: string;
}

export interface QuestionBank {
  beforeCoding: BeforeCodingQuestion[];
  duringCoding: DuringCodingQuestion[];
  afterSolution: AfterSolutionQuestion[];
  optimizationProbes: OptimizationProbe[];
  edgeCaseProbes: EdgeCaseProbe[];
  followUpVariations: FollowUpVariation[];
  commonMistakes: CommonMistake[];
}

export interface BeforeCodingQuestion {
  question: string;
  purpose: string;
  goodAnswerSignals: string[];
  whenToAsk: string;
}

export interface DuringCodingQuestion {
  question: string;
  purpose: string;
  trigger: string;
  goodAnswerSignals: string[];
}

export interface AfterSolutionQuestion {
  question: string;
  purpose: string;
  expectedAnswerRange: string;
  goodAnswerSignals: string[];
}

export interface OptimizationProbe {
  question: string;
  appliesWhen: string;
  optimalDirection: string;
}

export interface EdgeCaseProbe {
  case: string;
  question: string;
  whyTricky: string;
}

export interface FollowUpVariation {
  variation: string;
  howItChangesApproach: string;
  difficultyDelta: 'harder' | 'similar' | 'easier';
}

export interface CommonMistake {
  mistake: string;
  detectionSignal: string;
  questionToAsk: string;
  teachingMoment: string;
}

export interface SessionSummary {
  id: string;
  problemTitle: string;
  problemDifficulty: string;
  problemTopics: string[];
  overallScore: number;
  date: string;
  durationSeconds: number;
}

export interface DashboardData {
  sessions: SessionSummary[];
  scoreOverTime: { date: string; score: number }[];
  dimensionAverages: Record<string, number>;
  topicsAttempted: string[];
  topicsMissing: string[];
}
