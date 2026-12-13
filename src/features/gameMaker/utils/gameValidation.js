import { DURATION_OPTIONS, GAME_LIMITS, POINTS_OPTIONS, QUESTION_TYPES } from "../constants.js";
import { richTextToPlainPreview } from "../../../utils/richTextUtils.js";

const bounded = (value, max) => typeof value === "string" && value.length <= max;
const questionKeys = ["id", "type", "prompt", "options", "correctIndex", "durationSec", "points", "image"];
const allowedKeys = [...questionKeys, "richText", "optionImages", "correctIndices"];
function validText(value, limit, rich, required) {
  if (!bounded(value, rich ? 12000 : limit)) return false;
  const text = rich ? richTextToPlainPreview(value, 0) : value;
  return text.length <= limit && (!required || !!text.trim());
}

export function normalizeGameTitle(title) {
  return typeof title === "string" ? title.trim().replace(/\s+/g, " ").toLowerCase() : "";
}

export function validateQuiz(quiz, { ready = false } = {}) {
  const errors = [];
  if (!quiz || typeof quiz !== "object") return ["A game is required."];
  if (!bounded(quiz.title, GAME_LIMITS.title) || (ready && !normalizeGameTitle(quiz.title))) {
    errors.push("Enter a game title of up to 120 characters.");
  }
  if (!bounded(quiz.subject, GAME_LIMITS.subject)) errors.push("Subject is too long or invalid.");
  if (!Array.isArray(quiz.classTags) || quiz.classTags.length > GAME_LIMITS.classTags ||
      new Set(quiz.classTags).size !== quiz.classTags.length ||
      quiz.classTags.some((tag) => !bounded(tag, 310) || !tag.includes("_") || tag.includes("/"))) {
    errors.push("Choose valid, distinct classes.");
  }
  if (!Array.isArray(quiz.questions) || quiz.questions.length > GAME_LIMITS.questions ||
      (ready && quiz.questions.length === 0)) {
    return [...errors, "A game can have up to 50 questions and needs at least one to launch."];
  }

  const questionIds = new Set();
  for (const [index, question] of quiz.questions.entries()) {
    const label = `Question ${index + 1}`;
    if (!question || typeof question !== "object" ||
        Object.keys(question).some((key) => !allowedKeys.includes(key)) ||
        (question.richText !== undefined && typeof question.richText !== "boolean") ||
        !questionKeys.every((key) => Object.hasOwn(question, key))) {
      errors.push(`${label} has invalid fields.`);
      continue;
    }
    if (!bounded(question.id, 128) || !question.id.trim() || questionIds.has(question.id)) {
      errors.push(`${label} needs a unique ID.`);
    }
    questionIds.add(question.id);
    if (!QUESTION_TYPES.includes(question.type)) errors.push(`${label} has an unsupported type.`);
    if (!DURATION_OPTIONS.includes(question.durationSec)) errors.push(`${label} has an unsupported time limit.`);
    if (!POINTS_OPTIONS.includes(question.points)) errors.push(`${label} has an unsupported points value.`);
    if (!validText(question.prompt, GAME_LIMITS.prompt, question.richText, ready)) {
      errors.push(`${label} needs question text of up to 500 characters.`);
    }
    if (!Array.isArray(question.options) || question.options.length < 2 || question.options.length > 4 ||
        question.options.some((option, i) => !validText(option, GAME_LIMITS.option, question.richText, ready && !question.optionImages?.[i]))) {
      errors.push(`${label} needs 2 to 4 valid options.`);
    } else if (question.type === "true_false" &&
      (question.options.length !== 2 || question.options[0] !== "True" || question.options[1] !== "False")) {
      errors.push(`${label} must use the fixed True and False options.`);
    }
    if (question.type === "multi_select") {
      const keys = question.correctIndices;
      if (question.correctIndex !== null || !Array.isArray(keys) || (ready && keys.length < 2) ||
          keys.length !== new Set(keys).size || keys.some((i) => !Number.isInteger(i) || i < 0 || i >= question.options?.length)) {
        errors.push(`${label} needs at least two distinct correct answers to be ready.`);
      }
    } else if (question.correctIndices !== undefined || ((ready || question.correctIndex !== null) &&
      (!Number.isInteger(question.correctIndex) || question.correctIndex < 0 ||
        !Array.isArray(question.options) || question.correctIndex >= question.options.length))) {
      errors.push(`${label} needs one valid correct answer.`);
    }
    if (question.optionImages !== undefined && (!Array.isArray(question.optionImages) ||
        question.optionImages.length !== question.options?.length)) {
      errors.push(`${label} has mismatched answer images.`);
      continue;
    }
    const images = [question.image, ...(question.optionImages || [])];
    if (images.some((image) => image !== null && (!image || typeof image !== "object" ||
        Object.keys(image).length !== 3 || !bounded(image.url, 2048) ||
        !/^https:\/\/[^\s]+$/i.test(image.url) || !bounded(image.key, 512) ||
        !image.key.startsWith("task-media/") || !bounded(image.alt, 240) ||
        (ready && !image.alt.trim())))) {
      errors.push(`${label} needs a valid image and description for each picture.`);
    }
  }

  // Serialize only well-formed questions to avoid circular or unsupported inputs.
  if (!errors.length && new TextEncoder().encode(JSON.stringify(quiz.questions)).length > GAME_LIMITS.quizBytes) {
    errors.push("Quiz content exceeds 700 KiB.");
  }
  return errors;
}
