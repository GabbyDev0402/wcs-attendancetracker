import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { db } from "../../../firebase/config";
import { toast, confirmDialog } from "../../../context/FeedbackContext";
import { loadQuiz, saveQuiz } from "../services/gameLibraryService";
import { validateQuiz } from "../utils/gameValidation";

export function newQuestion() {
  return {
    id: crypto.randomUUID(), type: "multiple_choice", prompt: "", image: null,
    options: ["", "", "", ""], correctIndex: null, points: 1000, durationSec: 20,
  };
}

export function useGameBuilder(ownerId, gameId) {
  const key = `game-draft:${ownerId}:${gameId || "new"}`;
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState([]);
  const [generation, setGeneration] = useState(0);
  const pending = useRef(null);
  const busy = saving || uploading;

  useEffect(() => {
    let active = true;
    async function open() {
      try {
        const stored = JSON.parse(sessionStorage.getItem(key) || "null");
        if (stored && Number.isInteger(stored.revision) && !validateQuiz(stored.quiz).length) {
          setData({ ...stored, dirty: true, recovered: true });
          return;
        }
      } catch { /* Storage can be disabled by the browser. */ }
      const initial = gameId ? await loadQuiz(db, ownerId, gameId) : {
        revision: 0, state: "draft", quiz: { title: "", subject: "", classTags: [], questions: [newQuestion()] },
      };
      if (active) setData(initial);
    }
    open().catch((error) => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, [key, ownerId, gameId, generation]);

  useEffect(() => {
    if (!data?.dirty) return;
    pending.current = data;
    function persist() {
      if (!pending.current) return;
      try { sessionStorage.setItem(key, JSON.stringify(pending.current)); }
      catch { toast.warning("Browser draft storage unavailable. Save your game before leaving."); }
    }
    const timer = setTimeout(persist, 350);
    return () => clearTimeout(timer);
  }, [data, key]);

  useEffect(() => {
    function flush() {
      if (!pending.current) return;
      try { sessionStorage.setItem(key, JSON.stringify(pending.current)); }
      catch { /* The unload prompt still protects the current tab. */ }
    }
    function beforeUnload(event) {
      if (pending.current || busy) {
        flush();
        event.preventDefault();
        event.returnValue = "";
      }
    }
    function guard(event) {
      const link = event.target.closest?.("a[href]");
      if (!link || event.metaKey || event.ctrlKey || link.target === "_blank") return;
      if (busy || (pending.current && !window.confirm("Leave the builder? Unsaved edits will stay in this tab."))) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", guard, true);
    return () => {
      flush();
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", guard, true);
    };
  }, [key, busy]);

  function update(patch) {
    setData((old) => ({ ...old, dirty: true, recovered: false, quiz: { ...old.quiz, ...patch } }));
    setErrors([]);
  }

  const clearDraft = useCallback(() => {
    pending.current = null;
    try { sessionStorage.removeItem(key); } catch { /* Storage unavailable. */ }
  }, [key]);

  async function discard() {
    if (!await confirmDialog({ title: "Discard unsaved changes?", message: "This clears your local draft.", confirmText: "Discard" })) return;
    clearDraft();
    setData(null);
    setErrors([]);
    setGeneration((value) => value + 1);
  }

  const save = useCallback(async (state, copy = false) => {
    if (!data || busy) return;
    const issues = validateQuiz(data.quiz, { ready: state === "ready" });
    setErrors(issues);
    if (issues.length) return;
    setSaving(true);
    try {
      const saved = await saveQuiz(db, ownerId, copy ? null : gameId, copy ? 0 : data.revision, data.quiz, state);
      clearDraft();
      setData({ quiz: data.quiz, state, revision: saved.revision });
      toast.success(state === "ready" ? "Quiz saved and ready." : "Draft saved.");
      if (saved.id !== gameId) navigate(`/teacher/game-maker/${saved.id}/edit`, { replace: true });
    } catch (error) {
      setErrors([error.message]);
    } finally {
      setSaving(false);
    }
  }, [data, busy, ownerId, gameId, clearDraft, navigate]);

  useEffect(() => {
    function shortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!event.repeat) save(data?.state || "draft");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [save, data?.state]);
  return { data, update, discard, save, errors, busy, saving, uploading, setUploading, loadError };
}
