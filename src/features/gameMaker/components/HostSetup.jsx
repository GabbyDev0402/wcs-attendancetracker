import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { Radio, X } from "lucide-react";
import { db } from "../../../firebase/config";
import { DEFAULT_GAME_SETTINGS } from "../constants";
import { launchGame } from "../services/gameSessionService";

export function ActiveLobbies({ hostId }) {
  const [games, setGames] = useState([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const stop = onSnapshot(query(collection(db, "activeGames"), where("hostId", "==", hostId)),
      snap => setGames(snap.docs.map(d => d.data())), () => setError(true));
    const timer = setInterval(() => setGames(prev => prev.filter(g => g.expiresAt.toMillis() > Date.now())), 30000);
    return () => { stop(); clearInterval(timer); };
  }, [hostId]);
  if (error) return <p role="alert">Couldn’t check for live games. Reload to reconnect.</p>;
  return games.filter(g => g.hostId === hostId && g.expiresAt.toMillis() > Date.now()).map(g =>
    <Link key={g.sessionId} to={`/teacher/game-maker/live/${g.sessionId}`}
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-teal-500/40 bg-teal-500/10 p-4">
      <Radio className="text-teal-500" /><strong>{g.title}</strong>{g.className}
      <span className="ml-auto font-semibold">Resume live game →</span>
    </Link>);
}

const toggles = [
  ["showQuestionsOnStudentScreens", "Show questions on student screens", "Turn off when sharing your screen with the class."],
  ["shuffleOptions", "Shuffle answer choices", "Everyone sees the same shuffled order. True / False stays fixed."],
  ["soundEnabled", "Sound effects", "Play a cue on the host screen at the start and end of each round."],
];

export default function HostSetup({ game, classes, hostId, close }) {
  const dialog = useRef(null);
  const navigate = useNavigate();
  const available = classes.filter(c => c.enabled);
  const [tag, setTag] = useState(available.find(c => game.classTags.includes(c.classTag))?.classTag ?? "");
  const [settings, setSettings] = useState(DEFAULT_GAME_SETTINGS);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [access, setAccess] = useState(null);
  useEffect(() => {
    if (!tag) return;
    // A missing document has no teacherId for the direct-read rule to check.
    // This scoped query can return an empty result and observes admin repairs.
    const owned = query(collection(db, "gameClassAccess"), where("teacherId", "==", hostId));
    return onSnapshot(owned, { includeMetadataChanges: true }, snapshot => {
      if (snapshot.metadata.fromCache) return setAccess(null);
      const data = snapshot.docs.find(d => d.id === tag)?.data();
      const verified = data?.enabled && data.teacherId === hostId && hostId + "_" + data.classId === tag;
      setAccess({ tag, verified, message: verified ? "Class access verified" :
        data ? "Class access is disabled. Check for duplicate assignments and reconcile Game Maker access." :
          "This class hasn’t synced. In Admin → Teachers, click Reconcile Game Maker access beside your name." });
    }, err => {
      setAccess({ tag, verified: false, message: err.code === "permission-denied"
        ? "Firestore denied access to your teacher’s class records. Check the published gameClassAccess rules and teacher account."
        : "Couldn’t verify access. Check your connection and reopen this dialog." });
    });
  }, [tag, hostId]);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  async function open() {
    setPending(true);
    try {
      const id = await launchGame(db, hostId, game.id, tag, settings);
      navigate(`/teacher/game-maker/live/${id}`);
    } catch (err) {
      setPending(false);
      setError(err.code === "permission-denied" ? "Class and quiz verified. Firestore rejected lobby creation. Check the published live game rules and the device clock." : err.message);
    }
  }
  return <dialog ref={dialog} aria-labelledby="host-title" onCancel={e => pending ? e.preventDefault() : close()}
    className="m-auto w-[min(92vw,30rem)] rounded-3xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/65 dark:bg-slate-900 dark:text-white">
    <fieldset disabled={pending} className="min-w-0 space-y-5">
      <div className="flex justify-between"><h2 id="host-title" className="font-heading text-xl font-bold">Host live game</h2>
        <button aria-label="Close" onClick={close}><X /></button></div>
      <p className="wrap-anywhere font-semibold text-brand-700 dark:text-brand-300">{game.title} · {game.questionCount} {game.questionCount === 1 ? "question" : "questions"}</p>
      <label className="block text-sm font-semibold">Class
        <select value={tag} onChange={e => { setError(""); setAccess(null); setTag(e.target.value); }} className="mt-2 w-full rounded-xl border border-slate-300 p-3 dark:border-slate-700 dark:bg-slate-950">
          <option value="">{available.length ? "Select a class" : "No eligible classes assigned"}</option>
          {available.map(c => <option key={c.classTag} value={c.classTag}>{c.className}</option>)}
        </select>
      </label>
      {tag && <p role="status" className={`text-sm ${access?.verified ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-200"}`}>
        {access?.tag === tag ? access.message : "Checking class access…"}
      </p>}
      {toggles.map(([key, label, note]) => <label key={key} className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-1 size-5 shrink-0 accent-brand-600" checked={settings[key]}
          onChange={e => setSettings({ ...settings, [key]: e.target.checked })} />
        <span className="text-sm font-semibold">{label}<span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">{note}</span></span>
      </label>)}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{error}</p>}
      <button disabled={!access?.verified || access.tag !== tag || !available.some(c => c.classTag === tag)} onClick={open} className="w-full rounded-xl bg-brand-600 p-3 font-semibold text-white disabled:opacity-50">{pending ? "Opening…" : "Open lobby"}</button>
    </fieldset>
  </dialog>;
}
