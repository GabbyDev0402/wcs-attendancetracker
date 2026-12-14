import { GAME_SCHEMA_VERSION, GAME_TYPE, QUESTION_TYPES } from "./constants.js";
import { validateQuiz } from "./utils/gameValidation.js";

export { modes as GAME_MODES } from "./utils/modes.js";

export const GAME_TYPES = Object.freeze({
  [GAME_TYPE]: Object.freeze({
    label: "Live Quiz",
    enabled: true,
    schemaVersion: GAME_SCHEMA_VERSION,
    questionTypes: QUESTION_TYPES,
    validate: validateQuiz,
  }),
});
