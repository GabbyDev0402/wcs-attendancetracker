import { useState } from "react";
import { Triangle, Diamond, Circle, Square } from "lucide-react";
import RichTextDisplay from "../../../components/RichTextDisplay";
import { quizHtml } from "../utils/quizChoices";
import { isRichTextEmpty } from "../../../utils/richTextUtils";

const tiles = ["bg-rose-700", "bg-blue-700", "bg-amber-700", "bg-emerald-700"];
const shapes = [Triangle, Diamond, Circle, Square];

export default function QuestionPreview({ questions, start }) {
  const [index, setIndex] = useState(start);
  const [answers, setAnswers] = useState([]);
  const [checked, setChecked] = useState(false);
  const question = questions[index];
  const multi = question.type === "multi_select";
  const keys = multi ? question.correctIndices : question.correctIndex === null ? [] : [question.correctIndex];
  const correct = keys.length === answers.length && keys.every((i) => answers.includes(i));
  function renderText(value, fallback) {
    if (!question.richText) return value || fallback;
    return isRichTextEmpty(value) ? fallback : <RichTextDisplay content={quizHtml(value)} className="!text-inherit [&_*]:!text-inherit [&_p]:!text-inherit" />;
  }
  function go(next) {
    setAnswers([]);
    setChecked(false);
    setIndex(next);
  }
  return (
    <div className="space-y-5 text-center">
      <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold">
        <span>Question {index + 1} of {questions.length}</span>
        <span>{question.durationSec}s · {question.points} points</span>
      </div>
      <div className="wrap-anywhere whitespace-pre-wrap font-heading text-2xl font-bold">{renderText(question.prompt, "Untitled question")}</div>
      {multi && <p>Select all that apply.</p>}
      {question.image && <img src={question.image.url} alt={question.image.alt} className="mx-auto max-h-48 object-contain" />}
      <div className="grid gap-3 sm:grid-cols-2">
        {question.options.map((option, i) => {
          const Shape = shapes[i];
          const selected = answers.includes(i);
          const image = question.optionImages?.[i];
          return <button key={i} aria-pressed={selected} onClick={() => {
            setAnswers(multi ? selected ? answers.filter((v) => v !== i) : [...answers, i] : [i]);
            setChecked(!multi);
          }}
            className={`${tiles[i]} flex min-h-20 items-center gap-3 rounded-xl p-4 text-left font-semibold text-white ${selected ? "ring-4 ring-brand-400" : ""}`}>
            <Shape className="size-5 shrink-0" />
            <div className="min-w-0 wrap-anywhere">
              {image && <img src={image.url} alt={image.alt} className="mb-2 max-h-32 rounded-lg object-contain" />}
              {renderText(option, image ? null : "…")}
            </div>
          </button>;
        })}
      </div>
      {multi && <button disabled={!answers.length} className="rounded-xl bg-brand-600 px-4 py-2 font-semibold text-white disabled:opacity-50" onClick={() => setChecked(true)}>Check answers</button>}
      <p role="status" className="min-h-6 text-sm font-medium">{checked &&
        (keys.length < (multi ? 2 : 1) ? "Set the correct answers in the editor." : correct ? "Correct!" : "Try again.")}</p>
      <div className="flex justify-between text-sm font-semibold">
        <button disabled={index === 0} className="disabled:opacity-40" onClick={() => go(index - 1)}>Previous</button>
        <button disabled={index === questions.length - 1} className="disabled:opacity-40" onClick={() => go(index + 1)}>Next question</button>
      </div>
    </div>
  );
}
