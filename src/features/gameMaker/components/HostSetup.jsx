import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { onValue, ref as rtdbRef } from "firebase/database";
import { Radio, X } from "lucide-react";
import { db, rtdb } from "../../../firebase/config";
import { GAME_MODES as modes } from "../gameRegistry";
import { DEFAULT_GAME_SETTINGS } from "../constants";
import { teams } from "../utils/modes";
import { launchGame } from "../services/gameSessionService";
import { isQuotaError, loadCachedAccess, saveCachedAccess } from "../utils/firestoreFallback";
import { hydrateRtdbActiveGame } from "../utils/rtdbAdapter";

export function ActiveLobbies({ hostId }) {
  const [games, setGames] = useState([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const stop = onValue(
      rtdbRef(rtdb, `hostActiveGames/${hostId}`),
      (snap) => {
        setError(false);
        const rows = Object.values(snap.val() || {})
          .map(hydrateRtdbActiveGame)
          .filter(Boolean);
        setGames(rows);
      },
      () => setError(true),
    );
    const timer = setInterval(
      () => setGames((prev) => prev.filter((g) => g.expiresAt && g.expiresAt.toMillis() > Date.now())),
      30000,
    );
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [hostId]);
  if (error) return <p role="alert">Couldn’t check for live games. Reload to reconnect.</p>;
  return games
    .filter((g) => g.hostId === hostId && g.expiresAt && g.expiresAt.toMillis() > Date.now())
    .map((g) => (
      <Link
        key={g.sessionId}
        to={`/teacher/game-maker/live/${g.sessionId}`}
        className="flex flex-wrap items-center gap-3 rounded-2xl border border-teal-500/40 bg-teal-500/10 p-4"
      >
        <Radio className="text-teal-500" />
        <strong>{g.title}</strong>
        {g.className}
        <span className="ml-auto font-semibold">Resume live game →</span>
      </Link>
    ));
}

const toggles = [
  [
    "showQuestionsOnStudentScreens",
    "Show questions on student screens",
    "Turn off when sharing your screen with the class.",
  ],
  [
    "shuffleOptions",
    "Shuffle answer choices",
    "Everyone sees the same shuffled order. True / False stays fixed.",
  ],
  ["soundEnabled", "Sound effects", "Play a cue on the host screen at the start and end of each round."],
];

function ModeArt({ index }) {
  return (
    <svg aria-hidden viewBox="0 0 150 78" className="mx-auto mb-2 w-full max-w-36">
      <rect width="150" height="78" rx="14" fill={["#332481", "#075985", "#502654"][index]} />
      <circle cx="75" cy="76" r="65" fill="#fff" opacity=".09" />
      <path d="M22 22h10m-5 -5v10m91 24h10m-5 -5v10" stroke="#fff" strokeWidth="3" opacity=".7" />
      {index === 0 ? (
        <g stroke="#f9b626" strokeWidth="6" fill="none">
          <path d="M57 23H41Q40 47 69 42M93 23H109Q110 47 81 42M75 42V60M58 62H92" />
          <path d="M56 17H94Q95 49 75 49Q55 49 56 17" fill="#ffdf69" />
          <path d="M62 20L64 32" stroke="white" strokeWidth="4" />
        </g>
      ) : index === 1 ? (
        <g transform="rotate(-7 75 40)">
          <path d="M10 44H51M16 52H43M33 35H60" stroke="#65e5ff" strokeWidth="4" />
          <path
            d="M36 55L39 32H54L67 17H92L107 35Q127 35 126 55Z"
            fill="#ff5346"
            stroke="#1c193b"
            strokeWidth="3"
          />
          <path d="M61 34L70 21H90L101 34Z" fill="#b9f4ff" />
          {[57, 105].map((x) => (
            <circle key={x} cx={x} cy="55" r="9" fill="#ccd6ee" stroke="#151b39" strokeWidth="6" />
          ))}
        </g>
      ) : (
        <g>
          {[30, 81].map((x, i) => (
            <g key={x} transform={"translate(" + x + " 15) rotate(" + (i ? 12 : -12) + " 20 24)"}>
              <path
                d="M0 6L20 0L40 6V25Q40 40 20 51Q0 40 0 25Z"
                fill={i ? "#1ea5ec" : "#fa4c53"}
                stroke="white"
                strokeWidth="3"
              />
              <path d="M20 12L24 20L33 21L26 27L28 36L20 31L12 36L14 27L7 21L16 20Z" fill="#ffe491" />
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}

export default function HostSetup({ game, classes, hostId, close }) {
  const dialog = useRef(null);
  const navigate = useNavigate();
  const available = classes.filter((c) => c.enabled);
  const [tag, setTag] = useState(available.find((c) => game.classTags.includes(c.classTag))?.classTag ?? "");
  const [mode, setMode] = useState("live_quiz");
  const [track, setTrack] = useState("island");
  const [kingdoms, setKingdoms] = useState([0, 1]);
  const count = kingdoms.length;
  const [settings, setSettings] = useState(DEFAULT_GAME_SETTINGS);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [access, setAccess] = useState(null);
  useEffect(() => {
    if (!tag) return;
    // A missing document has no teacherId for the direct-read rule to check.
    // This scoped query can return an empty result, observes admin repairs, and
    // falls back to cached class access if Firestore read quota is exceeded.
    const owned = query(collection(db, "gameClassAccess"),
      where("teacherId", "==", hostId), where("classTag", "==", tag));
    const applyAccess = (data, fromFallback = false) => {
      const verified = Boolean(data?.enabled && data.teacherId === hostId && hostId + "_" + data.classId === tag);
      if (verified && !fromFallback) saveCachedAccess(tag, data);
      setAccess({
        tag,
        verified,
        message: verified
          ? fromFallback
            ? "Class access verified (cached)"
            : "Class access verified"
          : data
            ? "Class access is disabled. Ask your administrator to check for duplicate assignments."
            : "Class access is pending. It syncs automatically when an administrator opens the dashboard.",
      });
    };
    return onSnapshot(
      owned,
      { includeMetadataChanges: true },
      (snapshot) => {
        const docData = snapshot.docs.find((d) => d.id === tag)?.data();
        if (snapshot.metadata.fromCache) {
          const cached = docData || loadCachedAccess(tag);
          if (cached) applyAccess(cached, true);
          else setAccess(null);
          return;
        }
        applyAccess(docData, false);
      },
      (err) => {
        if (isQuotaError(err)) {
          const cached = loadCachedAccess(tag);
          if (cached) {
            applyAccess(cached, true);
            return;
          }
        }
        setAccess({
          tag,
          verified: false,
          message:
            err.code === "permission-denied"
              ? "Firestore denied access to your teacher’s class records. Check the published gameClassAccess rules and teacher account."
              : "Couldn’t verify access. Check your connection and reopen this dialog.",
        });
      },
    );
  }, [tag, hostId]);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  async function open() {
    setPending(true);
    try {
      const id = await launchGame(db, hostId, game.id, tag, settings, mode, count, track, kingdoms, rtdb);
      navigate(`/teacher/game-maker/live/${id}`);
    } catch (err) {
      setPending(false);
      setError(
        err.code === "permission-denied"
          ? "Class and quiz verified. Firestore rejected lobby creation. Check the published live game rules and the device clock."
          : err.message,
      );
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="host-title"
      onCancel={(e) => (pending ? e.preventDefault() : close())}
      className="m-auto w-[min(92vw,42rem)] rounded-3xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/65 dark:bg-slate-900 dark:text-white"
    >
      <fieldset disabled={pending} className="min-w-0 space-y-5">
        <div className="flex justify-between">
          <h2 id="host-title" className="font-heading text-xl font-bold">
            Choose a game mode
          </h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <p className="wrap-anywhere font-semibold text-brand-700 dark:text-brand-300">
          {game.title} · {game.questionCount} {game.questionCount === 1 ? "question" : "questions"}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(modes).map(([key, name], i) => (
            <button
              key={key}
              aria-pressed={mode === key}
              onClick={() => setMode(key)}
              className={
                "min-w-0 rounded-2xl border-2 p-1 text-xs sm:p-2 sm:text-sm font-bold transition motion-safe:hover:-translate-y-1 " +
                (mode === key
                  ? "border-indigo-400 bg-indigo-600 text-white shadow-lg"
                  : "border-slate-400/30")
              }
            >
              <ModeArt index={i} />
              {name}
              <span className="mt-1 block text-xs font-normal">
                {["Classic solo quiz", "Race for points", "Castle Clash"][i]}
              </span>
            </button>
          ))}
        </div>
        {mode === "team_battle" && (
          <div>
            <div className="flex items-center gap-3">
              Teams{" "}
              {[2, 3, 4].map((n) => (
                <button
                  key={n}
                  aria-pressed={count === n}
                  className="rounded-xl border px-4 py-2 aria-pressed:bg-indigo-600 aria-pressed:text-white"
                  onClick={() => setKingdoms([...new Set([...kingdoms, 0, 1, 2, 3])].slice(0, n))}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {kingdoms.map((id, i) => (
                <label key={i} className="text-sm">
                  Team {i + 1}
                  <select
                    className="block rounded-xl border p-2 dark:bg-slate-900"
                    value={id}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setKingdoms(kingdoms.map((k) => (k === id ? next : k === next ? id : k)));
                    }}
                  >
                    {teams.map((name, j) => (
                      <option key={name} value={j}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs">
              Choosing another team’s kingdom swaps them. Balance, shuffle or move students in the lobby.
            </p>
          </div>
        )}
        {mode === "speed_race" && (
          <div className="grid grid-cols-2 gap-3">
            {["island", "volcano"].map((key, i) => (
              <button
                key={key}
                onClick={() => setTrack(key)}
                aria-pressed={track === key}
                className="relative overflow-hidden rounded-xl border-2 border-transparent aria-pressed:border-yellow-400"
              >
                <img
                  src={"/turbo/" + key + ".webp"}
                  alt=""
                  className="h-24 w-full object-cover object-[50%_25%]"
                />
                <span className="absolute inset-x-0 bottom-0 bg-slate-950/80 p-1 font-bold text-white">
                  {track === key ? "✓ " : ""}
                  {i ? "Volcano Valley" : "Tropical Dash"}
                </span>
              </button>
            ))}
          </div>
        )}
        <label className="block text-sm font-semibold">
          Class
          <select
            value={tag}
            onChange={(e) => {
              setError("");
              setAccess(null);
              setTag(e.target.value);
            }}
            className="mt-2 w-full rounded-xl border border-slate-300 p-3 dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">{available.length ? "Select a class" : "No eligible classes assigned"}</option>
            {available.map((c) => (
              <option key={c.classTag} value={c.classTag}>
                {c.className}
              </option>
            ))}
          </select>
        </label>
        {tag && (
          <p
            role="status"
            className={`text-sm ${access?.verified ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-200"}`}
          >
            {access?.tag === tag ? access.message : "Checking class access…"}
          </p>
        )}
        {toggles.map(([key, label, note]) => (
          <label key={key} className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-5 shrink-0 accent-brand-600"
              checked={settings[key]}
              onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })}
            />
            <span className="text-sm font-semibold">
              {label}
              <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                {note}
              </span>
            </span>
          </label>
        ))}
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-300">
            {error}
          </p>
        )}
        <button
          disabled={!access?.verified || access.tag !== tag || !available.some((c) => c.classTag === tag)}
          onClick={open}
          className="w-full rounded-xl bg-brand-600 p-3 font-semibold text-white disabled:opacity-50"
        >
          {pending ? "Opening…" : "Open lobby"}
        </button>
      </fieldset>
    </dialog>
  );
}
