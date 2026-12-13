import { useEffect, useState } from "react";
import { ClipboardPaste, Plus, Type, X } from "lucide-react";
import { toast } from "../../../context/FeedbackContext";
import RichTextInput from "../../../components/RichTextInput";
import { importQuestionImage, uploadQuestionImage } from "../services/gameMediaService";
import { asRichQuestion, choiceLines, pasteChoices, quizHtml, removeChoice } from "../utils/quizChoices";
import QuestionImagePicker from "./QuestionImagePicker";

export default function QuestionEditor({ question, number, change, switchType, uploading, setUploading, busy }) {
  const [formatRow, setFormatRow] = useState(null);
  const [list, setList] = useState(null);
  const lines = choiceLines(list ?? "");
  const fixed = question.type === "true_false";
  const multi = question.type === "multi_select";
  const rich = asRichQuestion(question);
  const { options, correctIndex, correctIndices = [] } = rich;
  const images = rich.optionImages ?? options.map(() => null);

  function setImage(index, image) {
    if (index === null) change({ image });
    else change({ optionImages: images.map((item, i) => i === index ? image : item) });
  }

  async function upload(index, source, name) {
    if (busy || !source) return;
    setUploading(true);
    try {
      const image = typeof source === "string"
        ? await importQuestionImage(source, name)
        : await uploadQuestionImage(source);
      setImage(index, image);
    } catch (error) {
      if (typeof source === "string") throw error;
      toast.error(error.message);
    } finally {
      setUploading(false);
    }
  }

  useEffect(() => {
    function paste(event) {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      const file = Array.from(event.clipboardData?.files || []).find((item) => item.type.startsWith("image/"));
      if (file) {
        event.preventDefault();
        event.stopPropagation();
        const choice = event.target.closest?.("[data-choice]");
        upload(choice ? Number(choice.dataset.choice) : null, file);
      }
    }
    window.addEventListener("paste", paste, true);
    return () => window.removeEventListener("paste", paste, true);
  });

  function pasteText(event, start) {
    const lines = choiceLines(event.clipboardData.getData("text/plain"));
    if (!lines.length) return;
    event.preventDefault();
    event.stopPropagation();
    applyLines(lines, start);
  }

  function applyLines(lines, start) {
    try {
      const next = pasteChoices(rich, start, lines);
      if (options.slice(start, start + lines.length).some((value) => value.replace(/<[^>]*>/g, "").trim()) &&
          !window.confirm("Replace the existing answers in these rows? Their correct-answer marks will be cleared.")) return;
      change(next);
      setList(null);
      setFormatRow(null);
    } catch (error) {
      toast.warning(error.message);
    }
  }

  function picker(index, image, label) {
    return <QuestionImagePicker label={label} image={image} uploading={uploading}
      change={({ image: next }) => setImage(index, next)}
      upload={(source, name) => upload(index, source, name)} />;
  }

  return (
    <div className="space-y-4">
      <h2 className="font-heading text-lg font-bold">Question {number}</h2>
      <RichTextInput variant="quiz" minHeight={68} disabled={busy} value={quizHtml(rich.prompt)}
        placeholder="What would you like to ask?" onChange={(prompt) => change({ ...rich, prompt: quizHtml(prompt) })} />
      {picker(null, rich.image, "Question")}
      <fieldset className="min-w-0 space-y-2.5">
        <legend className="sr-only">Answers</legend>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-heading text-lg font-bold">Answers</h3>
          {!fixed && <div className="flex items-center rounded-xl bg-slate-100 p-1 dark:bg-slate-950/70">
            {["multiple_choice", "multi_select"].map((type) => (
              <button key={type} aria-pressed={type === question.type}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500 aria-pressed:bg-white aria-pressed:text-brand-700 aria-pressed:shadow-sm dark:text-slate-400 dark:aria-pressed:bg-brand-500/25 dark:aria-pressed:text-brand-200"
                onClick={() => type !== question.type && switchType(type)}>
                {type === "multi_select" ? "Multi-select" : "Single answer"}
              </button>
            ))}
          </div>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-slate-600 dark:text-slate-300">
          <span aria-live="polite">{fixed ? "Choose the correct answer." : multi
            ? `Select at least two letters · ${correctIndices.length} marked`
            : correctIndex == null ? "Select the letter of the correct answer." : `Correct answer · ${"ABCD"[correctIndex]}`}</span>
          {!fixed && <button aria-expanded={list !== null} onClick={() => setList(list === null ? "" : null)}
            className="flex items-center gap-1.5 rounded-lg px-2 py-2 font-semibold text-brand-700 hover:bg-brand-500/10 dark:text-brand-300">
            <ClipboardPaste className="size-4" />Paste choices
          </button>}
        </div>
        {!fixed && list !== null && <div className="space-y-2 rounded-xl bg-brand-500/10 p-3 text-sm">
          <label className="block">Paste 2–4 choices, one per line
            <textarea autoFocus rows={4} value={list} onChange={e => setList(e.target.value)}
              placeholder={"A. First answer\nB. Second answer"}
              className="mt-2 block w-full rounded-lg border border-slate-300 bg-white p-2 dark:border-slate-600 dark:bg-slate-950" />
          </label>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {lines.length > 4 && <span role="alert">Only four choices fit.</span>}
            <button onClick={() => setList(null)}>Cancel</button>
            <button disabled={!lines.length || lines.length > 4} onClick={() => applyLines(lines, 0)}
              className="rounded-lg bg-brand-600 px-3 py-2 font-semibold text-white disabled:opacity-50">Fill from A</button>
          </div>
        </div>}
        {options.map((option, index) => {
          const letter = "ABCD"[index];
          const correct = multi ? correctIndices.includes(index) : correctIndex === index;
          const formatting = formatRow === index;
          return (
            <div data-choice={index} key={letter} className={`quiz-choice @container rounded-xl border p-1.5 transition-colors focus-within:ring-2 focus-within:ring-brand-400/60 ${correct ? "border-emerald-500 bg-emerald-500/10" : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-950/40"}`}>
              <div className="flex flex-wrap items-center gap-1">
                <label className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-2.5 text-sm font-bold has-focus-visible:ring-2 has-focus-visible:ring-brand-400 ${correct ? "bg-emerald-700 text-white" : "bg-slate-100 hover:bg-brand-100 dark:bg-slate-800 dark:hover:bg-slate-700"}`}>
                  <input type={multi ? "checkbox" : "radio"} name="correct" aria-label={`Mark answer ${fixed ? option : letter} correct`} className="size-4 cursor-pointer accent-emerald-600"
                    checked={correct} onChange={() => change(multi
                      ? { correctIndices: correct ? correctIndices.filter((i) => i !== index) : [...correctIndices, index].sort() }
                      : { correctIndex: index })} />
                  {fixed ? option : letter}
                </label>
                {!fixed && <div className={`min-w-0 flex-1 ${formatting ? "order-last basis-full" : ""}`} onPasteCapture={(event) => pasteText(event, index)}>
                  <RichTextInput variant="quiz" minHeight={44} disabled={busy} value={quizHtml(option)}
                    className={formatting ? "choice-formatting" : "choice-plain"}
                    placeholder={`Answer ${letter}`} onChange={(html) => change({ ...rich, options: options.map((value, i) => i === index ? quizHtml(html) : value) })} />
                </div>}
                <div className="ml-auto flex items-center justify-end gap-1 text-slate-500 dark:text-slate-400 @max-[300px]:basis-full">
                  {!fixed && <button aria-label={`Format answer ${letter}`} title="Format answer" aria-expanded={formatting}
                    className="grid size-8 place-items-center rounded-lg hover:bg-brand-500/10 aria-expanded:bg-brand-500/20 aria-expanded:text-brand-500"
                    onClick={() => setFormatRow(formatting ? null : index)}><Type className="size-4" /></button>}
                  {!images[index] && picker(index, null, "Answer " + letter)}
                  {!fixed && options.length > 2 && <button aria-label={`Remove answer ${letter}`} title="Remove answer" className="grid size-8 place-items-center rounded-lg hover:bg-red-500/10 hover:text-red-500"
                    onClick={() => { setFormatRow(null); change(removeChoice(rich, index)); }}><X className="size-4" /></button>}
                </div>
              </div>
              {images[index] && picker(index, images[index], "Answer " + letter)}
            </div>
          );
        })}
        {!fixed && options.length < 4 && <button className="flex items-center gap-1 text-sm font-semibold text-brand-600 dark:text-brand-300" onClick={() => change({ options: [...question.options, ""], optionImages: [...images, null] })}><Plus className="size-4" />Add answer</button>}
      </fieldset>
    </div>
  );
}
