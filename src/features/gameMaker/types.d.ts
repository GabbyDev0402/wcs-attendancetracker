import type { Timestamp } from "firebase/firestore";

export type GameType = "live_quiz";
export type QuestionType = "multiple_choice" | "multi_select" | "true_false";
export type DurationSec = 10 | 20 | 30 | 60;
export type PointsMode = 0 | 1000 | 2000;
export type SessionPhase = "lobby" | "question" | "reveal" | "leaderboard" | "finished";
export type SessionStatus = "active" | "finished" | "abandoned";

export interface GameImage {
  url: string;
  key: string;
  alt: string;
}

export interface QuizQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options: string[];
  correctIndex: number | null;
  correctIndices?: number[];
  optionImages?: (GameImage | null)[];
  richText?: boolean;
  durationSec: DurationSec;
  points: PointsMode;
  image: GameImage | null;
}

export type DraftQuizQuestion = Omit<QuizQuestion, "correctIndex"> & {
  correctIndex: number | null;
};

export interface GameMetadata {
  schemaVersion: 1;
  gameType: GameType;
  ownerId: string;
  title: string;
  titleNormalized: string;
  subject: string;
  classTags: string[];
  questionCount: number;
  state: "draft" | "ready";
  revision: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GameContent {
  schemaVersion: 1;
  revision: number;
  questions: DraftQuizQuestion[];
}

export interface GameClassAccess {
  teacherId: string;
  classId: string;
  classTag: string;
  className: string;
  enabled: boolean;
  updatedAt: Timestamp;
}

export interface GameSettings {
  showQuestionsOnStudentScreens: boolean;
  shuffleOptions: boolean;
  soundEnabled: boolean;
}

export interface PublicQuestion {
  richText?: boolean;
  optionImages?: (GameImage | null)[];
  index: number;
  type: QuestionType;
  prompt: string | null;
  image: GameImage | null;
  options: string[];
  durationSec: DurationSec;
  points: PointsMode;
}

export interface GamePlayer {
  vehicleId?: number;
  paintId?: number;
  studentId: string;
  displayName: string;
  avatarUrl: string | null;
  state: "joined" | "removed";
  joinedAt: Timestamp;
  expiresAt: Timestamp;
}

export interface ScoreRow {
  attempts?: number;
  responses?: number;
  answeredMs?: number;
  studentId: string;
  score: number;
  streak: number;
  correctCount: number;
  totalResponseMs: number;
  rank: number;
  lastPoints: number;
  distance?: number;
  previousRank?: number;
  firstRank?: number;
  bestStreak?: number;
}

export interface QuestionResult {
  index: number;
  correctIndex: number | null;
  correctIndices?: number[];
  distribution: number[];
  answeredIds: string[];
  correctIds: string[];
  answeredCount: number;
  correctCount: number;
  eligibleCount: number;
}

export interface AccuracySummary {
  teamPoints?: number[];
  teamBuild?: number[];
  distribution?: number[];
  index: number;
  correctCount: number;
  answeredCount: number;
  eligibleCount: number;
}

export type PlayMode = "live_quiz" | "speed_race" | "team_battle";
export interface GameSession {
  mode?: PlayMode;
  modeSettings?: { max: number; count?: 2 | 3 | 4; kingdoms?: number[]; trackId?: "island" | "volcano" };
  raceStartAt?: Timestamp;
  teamState?: Record<string, number>;
  schemaVersion: 1;
  gameType: GameType;
  gameId: string;
  sourceRevision: number;
  hostId: string;
  classId: string;
  classTag: string;
  className: string;
  title: string;
  settings: GameSettings;
  status: SessionStatus;
  phase: SessionPhase;
  version: number;
  questionCount: number;
  qIndex: number;
  activeQuestion: PublicQuestion | null;
  questionStartedAt: Timestamp | null;
  acceptingAnswers: boolean;
  closedAt: Timestamp | null;
  eligiblePlayerIds: string[];
  standings: ScoreRow[];
  result: QuestionResult | null;
  accuracy: AccuracySummary[];
  scoredThrough: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  finishedAt: Timestamp | null;
  expiresAt: Timestamp;
}

export interface PrivateSessionQuiz {
  questions: QuizQuestion[];
  sourceRevision: number;
  createdAt: Timestamp;
  expiresAt: Timestamp;
}

export type GameAnswer = {
  studentId: string;
  qIndex: number;
  submittedAt: Timestamp;
  expiresAt: Timestamp;
} & ({ selectedIndex: number } | { selectedIndices: number[] });

export interface ActiveGame {
  sessionId: string;
  hostId: string;
  classTag: string;
  className: string;
  title: string;
  createdAt: Timestamp;
  expiresAt: Timestamp;
}

export interface ClockCalibration {
  measuredAt: Timestamp;
}
