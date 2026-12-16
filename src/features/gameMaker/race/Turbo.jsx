import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Dices,
  Maximize,
  Music,
  Volume2,
  VolumeX,
  Users,
  X,
  Power,
} from "lucide-react";
import RichTextDisplay from "../../../components/RichTextDisplay";
import { quizHtml } from "../utils/quizChoices";
import { rtdb } from "../../../firebase/config";
import { confirmDialog } from "../../../context/FeedbackContext";
import { saveRide } from "../services/gamePlayerService";
import { awards, drivers, paints, paintNames, vehicles, preferredCar, trackName } from "./race";
import Track, { Car } from "./Track";
import "@fontsource/nunito/latin-900.css";
import "@fontsource/racing-sans-one/latin-400.css";
import "@fontsource/yellowtail/latin-400.css";
import "./turbo.css";

const pad = (n) => String(n).padStart(2, "0");
const points = (n) => (n ?? 0).toLocaleString("en-US");
function Logo() {
  return (
    <div className="tt-logo" aria-label="Turbo Trails">
      <span>Turbo</span>
      <span>Trails</span>
    </div>
  );
}
function Garage({ uid, id, rows, me, offline, onRide }) {
  const self = rows.find((r) => r.studentId === uid) ?? me;
  const [ride, choose] = useState(() => ({ ...preferredCar(uid), ...self }));
  const [pending, save] = useState(false);
  const [message, status] = useState("");
  const { vehicleId: v, paintId: p } = ride;
  function pick(vehicleId, paintId) {
    choose({ vehicleId, paintId });
    status("");
  }
  async function ready() {
    save(true);
    try {
      if (onRide) {
        onRide(v, p);
        return;
      }
      await saveRide(rtdb, id, uid, v, p);
      try {
        localStorage.setItem("turbo:" + uid, JSON.stringify({ vehicleId: v, paintId: p }));
      } catch {
        /* optional */
      }
      status("Ready! Waiting for the teacher.");
    } catch {
      status("Couldn't save. Check your connection or wait for the race.");
    } finally {
      save(false);
    }
  }
  return (
    <main className="tt tt-garage">
      <div className="tt-shop">
        <Logo />
        <div className="tt-chip tt-joined">
          <Users fill="#53efb2" />
          {Math.max(1, rows.length)} joined
        </div>
        <div className="tt-display">
          <Car r={ride} />
        </div>
        <div className="tt-model">
          <button disabled={pending} aria-label="Previous car" onClick={() => pick((v + 7) % 8, p)}>
            <ChevronLeft />
          </button>
          <strong>
            {vehicles[v]} <em>{pad(self?.number ?? 1)}</em>
          </strong>
          <button disabled={pending} aria-label="Next car" onClick={() => pick((v + 1) % 8, p)}>
            <ChevronRight />
          </button>
        </div>
      </div>
      <fieldset className="tt-selector tt-panel" disabled={pending}>
        <h1>Choose your ride</h1>
        <div className="tt-tiles">
          {vehicles.map((name, i) => (
            <button key={name} title={name} aria-label={name} aria-pressed={i === v} onClick={() => pick(i, p)}>
              <Car r={{ vehicleId: i, paintId: i === v ? p : [0, 5, 7, 4, 6, 1, 3, 2][i] }} />
            </button>
          ))}
        </div>
        <h2>Paint</h2>
        <div className="tt-swatches">
          {paints.map((color, i) => (
            <button
              key={color}
              title={paintNames[i]}
              aria-label={paintNames[i]}
              aria-pressed={p === i}
              style={{ backgroundColor: color }}
              onClick={() => pick(v, i)}
            />
          ))}
        </div>
        <div className="tt-ready">
          <button
            className="tt-btn"
            aria-label="Randomize"
            onClick={() => pick(Math.floor(Math.random() * 8), Math.floor(Math.random() * 8))}
          >
            <Dices />
          </button>
          <button className="tt-btn mint" disabled={offline} onClick={ready}>
            {pending ? "Saving…" : "Ready!"}
          </button>
        </div>
        <p className="tt-identity" role="status">
          {self?.avatarUrl && <img src={self.avatarUrl} alt="" />}
          {offline ? "Reconnecting…" : message || self?.displayName}
        </p>
        <Link to="/student">← Dashboard</Link>
      </fieldset>
    </main>
  );
}

function Scores({ rows, uid }) {
  return (
    <ol className="tt-list">
      {rows.map((r, i) => (
        <li key={r.studentId}>
          <b>#{r.rank ?? i + 1}</b>
          <Car r={r} />
          <span>
            {r.displayName}
            {uid === r.studentId ? " (you)" : ""}
          </span>
          <strong>{points(r.score)} pts</strong>
        </li>
      ))}
    </ol>
  );
}

function Championship({ s, rows, id, uid, host }) {
  const [details, toggle] = useState(false);
  return (
    <main className="tt tt-final">
      <Logo />
      <div className="tt-finals">Championship • Final</div>
      <h1>Race complete!</h1>
      <div aria-hidden className="tt-confetti">
        {Array.from({ length: 64 }, (_, i) => (
          <i
            key={i}
            style={{
              left: ((i * 37) % 100) + "%",
              background: paints[i % 8],
              animationDelay: ((i * 17) % 31) / 10 + "s",
            }}
          />
        ))}
      </div>
      <div className="tt-podium">
        {[2, 1, 3].map((rank) => {
          const r = rows.find((r) => r.rank === rank);
          return (
            r && (
              <article key={rank} className={"place place" + rank}>
                <div className="tt-prize">
                  {rank === 1 && <span>🏆</span>}
                  <Car r={r} />
                </div>
                <strong>{rank}</strong>
                <h2 title={r.displayName}>{uid === r.studentId ? "You" : r.displayName}</h2>
                <b>{points(r.score)} pts</b>
              </article>
            )
          );
        })}
      </div>
      <footer>
        <button className="tt-btn" onClick={() => toggle(true)}>
          Full standings
        </button>
        {id ? (
          <Link className="tt-btn mint" to={host ? "/teacher/game-maker/reports/" + id : "/student"}>
            {host ? "View report" : "Dashboard"}
          </Link>
        ) : (
          <button className="tt-btn mint" onClick={() => location.reload()}>
            Race again
          </button>
        )}
      </footer>
      {details && (
        <Overlay title="Full standings" close={() => toggle(false)}>
          {awards(
            rows.filter((r) => r.rank),
            s.accuracy.length,
          ).map(([name, winners]) => (
            <p key={name}>
              {name} · {winners}
            </p>
          ))}
          <Scores rows={rows.filter((r) => r.rank)} uid={uid} />
        </Overlay>
      )}
    </main>
  );
}

function Overlay({ title, close, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog className="tt-panel tt-dialog" ref={dialog} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

function useStart(s, offset, host, run, blocked) {
  const [now, tick] = useState(Date.now);
  const fired = useRef(null);
  const start = s.phase === "lobby" && s.raceStartAt?.toMillis();
  const remaining =
    start && offset != null ? Math.min(3, Math.max(0, Math.ceil((start + 3000 - now - offset) / 1000))) : null;
  useEffect(() => {
    if (!start || remaining === 0) return;
    const timer = setInterval(() => tick(Date.now()), 100);
    return () => clearInterval(timer);
  }, [start, remaining]);
  useEffect(() => {
    if (!host || blocked || remaining !== 0 || fired.current === start) return;
    fired.current = start;
    run("next");
  }, [remaining, host, blocked, run, start]);
  return remaining;
}

function Lobby({ rows, roster, players, run, disabled, sound }) {
  return (
    <>
      <h2>Starting grid</h2>
      <p>
        {rows.length} of {roster.length} joined
      </p>
      <ul className="tt-list">
        {rows.map((r) => (
          <li key={r.studentId}>
            <Car r={r} />
            <span>
              {pad(r.number)} · {r.displayName}
            </span>
            <button
              disabled={disabled}
              aria-label={"Remove " + r.displayName}
              onClick={async () => {
                if (
                  await confirmDialog({
                    title: "Remove player",
                    message: "Remove " + r.displayName + " from this game?",
                    confirmText: "Remove",
                  })
                )
                  run("remove", r.studentId);
              }}
            >
              <X size={18} />
            </button>
          </li>
        ))}
      </ul>
      <button className="tt-btn" disabled={disabled} onClick={() => run("sound")}>
        Sound effects · {sound ? "On" : "Off"}
      </button>
      <p>Waiting</p>
      {roster
        .filter((p) => !players.some((m) => p.studentId === m.studentId))
        .map((p) => (
          <p key={p.studentId}>{p.displayName}</p>
        ))}
    </>
  );
}

function Review({ s }) {
  const q = s.activeQuestion;
  const keys = s.result.correctIndices ?? [s.result.correctIndex];
  return (
    <div className="tt-review">
      <p>Correct {keys.length > 1 ? "answers" : "answer"}</p>
      {keys.map((i) => (
        <div key={i}>
          <strong>{"ABCD"[i]}</strong>
          {q.optionImages?.[i] && <img src={q.optionImages[i].url} alt={q.optionImages[i].alt} />}
          {q.richText ? <RichTextDisplay content={quizHtml(q.options[i])} /> : q.options[i]}
        </div>
      ))}
    </div>
  );
}

export default function Turbo(props) {
  const {
    session: s,
    id,
    uid,
    host,
    me,
    players,
    roster,
    offline,
    offset,
    busy,
    error,
    run,
    Round,
    questions,
    seconds,
    answered,
    muted,
    toggleMute,
    music,
    toggleMusic,
    volume,
    setVolume,
  } = props;
  const [expanded, expand] = useState(false);
  const [lockedOn, lock] = useState(-1);
  const [photo, zoom] = useState(null);
  const [small, minimize] = useState(false);
  const [finish, finishRace] = useState(false);
  const [quiet, silence] = useState(true);
  const phase = s.phase,
    lobby = phase === "lobby",
    final = phase === "finished",
    answering = phase === "question";
  const disabled = offline || busy || offset == null;
  const countdown = useStart(s, offset, host, run, disabled);
  const rows = drivers(s, players);
  const mine = rows.find((r) => r.studentId === uid);
  const locked = answering && lockedOn === s.qIndex;
  const q = host ? questions[s.qIndex] : s.activeQuestion;
  const reveal = phase === "reveal";
  const names = new Map(rows.map((r) => [r.studentId, r.displayName]));
  const track = trackName(s.modeSettings.trackId);
  const audio = useRef(null);
  function unlock() {
    if (!window.AudioContext) return;
    try {
      audio.current ??= new AudioContext();
      if (audio.current.state === "suspended") audio.current.resume().catch(() => {});
    } catch {
      /* optional */
    }
  }
  useEffect(
    () => () => {
      audio.current?.close().catch(() => {});
      audio.current = null;
    },
    [],
  );
  useEffect(() => {
    if (!final) return;
    const timer = setTimeout(
      () => finishRace(true),
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 2100,
    );
    return () => clearTimeout(timer);
  }, [final]);
  useEffect(() => {
    const ctx = audio.current;
    if (!ctx || !s.settings.soundEnabled || (host ? muted : quiet) || document.hidden) return;
    const cue = countdown != null ? "lights" : final ? "win" : locked ? "rev" : reveal ? "drive" : null;
    if (!cue) return;
    const osc = ctx.createOscillator(),
      gain = ctx.createGain(),
      t = ctx.currentTime;
    const length = cue === "lights" ? 0.17 : cue === "rev" ? 0.35 : 1.1;
    osc.type = cue === "lights" ? "sine" : "triangle";
    osc.frequency.value = cue === "lights" ? (countdown ? 480 : 960) : cue === "win" ? 330 : 65;
    if (cue !== "lights")
      osc.frequency.exponentialRampToValueAtTime(cue === "win" ? 990 : cue === "drive" ? 370 : 160, t + length);
    gain.gain.setValueAtTime(0.042, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(t + length);
  }, [countdown, final, locked, reveal, s.settings.soundEnabled, host, muted, quiet]);
  if (lobby && !host && !s.raceStartAt)
    return <Garage {...{ uid, id, rows, me, offline }} onRide={props.onRide} />;
  if (final && finish) return <Championship {...{ s, rows, id, uid, host }} />;
  const [action, label] = lobby
    ? s.raceStartAt
      ? ["next", "Enter race"]
      : ["countdown", "Start race"]
    : answering
      ? s.acceptingAnswers
        ? ["close", "End question"]
        : ["score", "Score round"]
      : reveal
        ? ["leaders", "Standings"]
        : s.qIndex + 1 === s.questionCount
          ? ["finish", "Finish race"]
          : ["next", "Next question"];
  const panelHidden = (expanded && (host || !answering)) || locked || final || (!host && lobby);
  const correct = s.result?.correctIds.includes(uid);
  return (
    <main
      className={
        "tt tt-live " +
        (host ? "tt-host " : "tt-student ") +
        (panelHidden ? "tt-wide " : "") +
        (small && !panelHidden ? "tt-small" : "")
      }
      onPointerDown={unlock}
      onKeyDown={unlock}
    >
      <header className="tt-head">
        <Logo />
        {host && <strong className="tt-course">{track}</strong>}
        <span>{lobby ? rows.length + " joined" : "Round " + (s.qIndex + 1) + " / " + s.questionCount}</span>
        {host ? (
          <>
            {answering && (
              <b>
                {answered}/{s.eligiblePlayerIds.length} answered · {seconds}s
              </b>
            )}
            <button title="Music" aria-label="Music" aria-pressed={music} onClick={toggleMusic}>
              <Music />
            </button>
            {music && (
              <input
                type="range"
                aria-label="Volume"
                value={volume}
                onChange={(e) => setVolume(+e.target.value)}
              />
            )}
            <button aria-label="Mute all" aria-pressed={muted} onClick={toggleMute}>
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
            {document.fullscreenEnabled && (
              <button
                aria-label="Toggle fullscreen"
                onClick={() =>
                  document.fullscreenElement
                    ? document.exitFullscreen()
                    : document.documentElement.requestFullscreen()
                }
              >
                <Maximize />
              </button>
            )}
          </>
        ) : (
          <>
            <b>
              {mine?.rank ? "#" + mine.rank + " / " + rows.length : "Grid " + pad(mine?.number || 1)} ·{" "}
              {points(mine?.score)} pts
            </b>
            {s.settings.soundEnabled && (
              <button aria-label="Race sound" aria-pressed={!quiet} onClick={() => silence(!quiet)}>
                {quiet ? <VolumeX /> : <Volume2 />}
              </button>
            )}
            {!panelHidden && (
              <button className="tt-mobile" onClick={() => minimize(!small)}>
                {small ? "Show race" : "Hide race"}
              </button>
            )}
          </>
        )}
      </header>
      <div className="tt-body">
        <section className="tt-world">
          <Track {...{ s, rows, uid, locked }} finish={final} />
          {locked && (
            <div role="status" className="tt-chip tt-hit">
              ✓ Answer locked in
            </div>
          )}
          {mine?.streak > 1 && !locked && <div className="tt-chip tt-hit">🔥 {mine.streak} streak</div>}
          {s.raceStartAt && lobby && (
            <div className="tt-count" role="status">
              {countdown === 0 ? "GO!" : (countdown ?? "…")}
            </div>
          )}
          {final && (
            <button className="tt-btn tt-skip" onClick={() => finishRace(true)}>
              Skip to podium
            </button>
          )}
        </section>
        <section
          className="tt-panel tt-quiz"
          key={phase + s.qIndex}
          onClickCapture={(e) => {
            if (e.target.tagName === "IMG" && !e.target.closest("button")) {
              e.stopPropagation();
              zoom({ src: e.target.src, alt: e.target.alt });
            }
          }}
        >
          {lobby ? (
            host && (
              <Lobby
                sound={s.settings.soundEnabled}
                {...{ rows, roster, players, run }}
                disabled={disabled || !!s.raceStartAt}
              />
            )
          ) : answering && !host ? (
            <Round {...props} onLock={lock} />
          ) : (answering || reveal) && q ? (
            <>
              <h2 className={host ? "tt-projection" : ""}>
                {host
                  ? "Question " + (s.qIndex + 1)
                  : correct
                    ? "Correct! +" + (mine?.lastPoints ?? 0)
                    : !s.eligiblePlayerIds.includes(uid)
                      ? "Next round"
                      : s.result.answeredIds.includes(uid)
                        ? "Not quite"
                        : "No answer"}
              </h2>
              {host ? (
                <Round
                  q={q}
                  result={s.result}
                  seconds={seconds}
                  answered={answered}
                  eligible={s.eligiblePlayerIds.length}
                  names={names}
                />
              ) : (
                <Review s={s} />
              )}
            </>
          ) : (
            !final && (
              <>
                <h2>Race standings</h2>
                <Scores rows={rows} uid={uid} />
              </>
            )
          )}
        </section>
      </div>
      {(error || offline) && (
        <p className="tt-warning" role="alert">
          {offline ? "Reconnecting…" : error}
        </p>
      )}
      {!final && (
        <footer>
          <Link to={host ? "/teacher/game-maker" : "/student"} aria-label={host ? "Game Library" : "Dashboard"}>
            <ArrowLeft />
          </Link>
          {host ? (
            <>
              <button
                className="tt-btn"
                disabled={busy || offline}
                onClick={async () => {
                  if (
                    await confirmDialog({
                      title: lobby ? "Cancel lobby" : "End session",
                      message: lobby
                        ? "Close the lobby without saving a report?"
                        : "Save played rounds and show the podium?",
                      confirmText: lobby ? "Cancel lobby" : "End session",
                    })
                  )
                    run(lobby ? "abandon" : "endEarly");
                }}
              >
                <Power /> {lobby ? "Cancel lobby" : "End session"}
              </button>
              <button className="tt-btn" onClick={() => expand(!expanded)}>
                {expanded ? "Show panel" : "Expand race"}
              </button>
              <button
                className="tt-btn gold"
                disabled={
                  disabled ||
                  !questions.length ||
                  (lobby && (!rows.length || (!!s.raceStartAt && countdown !== 0)))
                }
                onClick={() => {
                  expand(false);
                  run(action);
                }}
              >
                {busy ? "Updating…" : label}
              </button>
            </>
          ) : (
            <>
              <span>
                {locked ? "Waiting for results…" : phase === "leaderboard" ? "Waiting for teacher…" : track}
              </span>
              {!locked && !answering && !lobby && (
                <button className="tt-btn" onClick={() => expand(!expanded)}>
                  {expanded ? "Show results" : "Expand race"}
                </button>
              )}
            </>
          )}
        </footer>
      )}
      {photo && (
        <Overlay title={photo.alt || "Image"} close={() => zoom(null)}>
          <img src={photo.src} alt={photo.alt} />
        </Overlay>
      )}
    </main>
  );
}
