export const GAME_SCHEMA_VERSION = 1;
export const GAME_TYPE = "live_quiz";
export const QUESTION_TYPES = Object.freeze(["multiple_choice", "multi_select", "true_false"]);
export const DURATION_OPTIONS = Object.freeze([10, 20, 30, 60]);
export const POINTS_OPTIONS = Object.freeze([0, 1000, 2000]);
export const DEFAULT_GAME_SETTINGS = Object.freeze({
  showQuestionsOnStudentScreens: true,
  shuffleOptions: false,
  soundEnabled: true,
});
export const GAME_LIMITS = Object.freeze({
  questions: 50,
  players: 50,
  title: 120,
  subject: 120,
  prompt: 500,
  option: 160,
  classTags: 50,
  quizBytes: 700 * 1024,
  sessionHours: 4,
});
