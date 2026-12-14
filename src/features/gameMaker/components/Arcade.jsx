import { useState } from "react";
import { balance, joinOrder, teamTable } from "../utils/modes";
import { Crown, Flame, Waves, Leaf, Zap, Trophy } from "lucide-react";
import "@fontsource/nunito/900.css";
import "./arcade.css";

const emblems = [Flame, Waves, Leaf, Zap];
const colors = ["#db2538", "#1265dd", "#018851", "#c27500"];
const magic = ["#ff6300", "#00deff", "#79ff29", "#ffe448"];
const levels = ["Foundation", "Outpost", "Fortress", "Enchanted castle", "Legendary kingdom"];

// Sprite sheet boundaries in source pixels. Guardians grow larger in later columns.
const cols = [0, 263, 523, 802, 1087, 1402];
const rows = [0, 274, 544, 823, 1122];
function Sprite({ kind, id, level }) {
  const pet = kind === "guardians";
  const x = pet ? cols[level] : level * 280,
    y = pet ? rows[id] : id * 280;
  const w = pet ? cols[level + 1] - x : 280,
    h = pet ? rows[id + 1] - y : 280;
  return (
    <span
      className={"cc-" + kind}
      style={{
        aspectRatio: w + "/" + h,
        backgroundImage: "url(/clash/" + kind + ".webp)",
        backgroundSize: (1402 / w) * 100 + "% " + (1122 / h) * 100 + "%",
        backgroundPosition: (100 * x) / (1402 - w) + "% " + (100 * y) / (1122 - h) + "%",
      }}
    />
  );
}

function Kingdom({ team: t, mine, lobby, final, reveal, won, contributions, children }) {
  const { level, upgraded, percent, last } = t.build;
  const Icon = emblems[t.kingdom];
  const evolve = reveal && upgraded;
  return (
    <article
      className={
        "cc-land " +
        (mine ? "cc-mine " : "") +
        (final && t.rank === 1 ? "cc-winner " : "") +
        (evolve ? "cc-up" : "")
      }
      style={{ "--banner": colors[t.kingdom], "--light": magic[t.kingdom], "--size": 51 + 5 * level + "%" }}
    >
      <div className="cc-scene" aria-hidden="true">
        <Sprite kind="castles" id={t.kingdom} level={level} />
        <Sprite kind="guardians" id={t.kingdom} level={level} />
        {reveal && last > 0 && (
          <div className="cc-magic">
            {Array.from({ length: contributions }, (_, i) => (
              <i
                key={i}
                style={{
                  "--dx": (i - (contributions - 1) / 2) * Math.min(36, 160 / contributions) + "px",
                  "--delay": (i * 0.45) / contributions + "s",
                }}
              />
            ))}
          </div>
        )}
        {evolve && <b className="cc-pop">Level up!</b>}
        {final && t.rank === 1 && <Trophy className="cc-cup" fill="#ffc338" />}
      </div>
      <div className="cc-card">
        <div className="cc-banner">
          <Icon size={20} fill="currentColor" />
          {t.name}
          {mine && <span className="cc-you">YOU</span>}
        </div>
        {!lobby && (
          <>
            <div className="cc-score">
              {t.members.length > 0 && <b>#{t.rank}</b>} {t.score.toLocaleString()} pts{" "}
              {won && <Crown aria-label="Round winner" fill="gold" color="gold" size={17} />}
            </div>
            <div className="cc-meter">
              <progress value={percent} max="100" aria-label={t.name + " castle"} />
              {percent}%
            </div>
            {(reveal || final || children) && (
              <div className="cc-stat">
                {levels[level]}
                {!final && " · +" + t.gain + " pts"}
                {t.streak >= 3 ? " 🔥" : ""}
              </div>
            )}
          </>
        )}
        {children}
      </div>
    </article>
  );
}
function Fireworks() {
  return (
    <div className="cc-fireworks" aria-hidden="true">
      {Array.from({ length: 60 }, (_, i) => (
        <i
          key={i}
          style={{
            left: [15, 79, 52][i % 3] + "%",
            top: [21, 33, 13][i % 3] + "%",
            background: magic[i % 4],
            "--angle": i * 42 + "deg",
            "--delay": (i % 3) * 0.47 + "s",
          }}
        />
      ))}
    </div>
  );
}

export default function Castle({ s, players, uid, run }) {
  const lobby = s.phase === "lobby",
    final = s.phase === "finished",
    reveal = s.phase === "reveal",
    board = s.phase === "leaderboard";
  const ids = lobby ? joinOrder(players) : [];
  const map = lobby ? balance(s, ids) : s.teamState;
  const table = teamTable(s);
  const winners = table.filter((t) => t.rank === 1);
  const highest = Math.max(...table.map((t) => t.gain));
  const complete = table.filter((t) => t.build.percent === 100).length;
  const mine = table.find((t) => t.i === map[uid]);
  const list = [...table].sort((a, b) => a.i - b.i);
  if (final && winners.length === 1) {
    const champion = list.splice(list.indexOf(winners[0]), 1)[0];
    list.splice(Math.floor((list.length + 1) / 2), 0, champion);
  }
  function reset(shuffle) {
    const order = [...ids];
    if (shuffle)
      for (let j = order.length - 1; j > 0; j--) {
        const k = Math.floor(Math.random() * (j + 1));
        [order[k], order[j]] = [order[j], order[k]];
      }
    run("teams", balance(s, order, true));
  }
  function move(id, i) {
    if (run && lobby && ids.includes(id)) run("teams", { ...map, [id]: i });
  }
  return (
    <section
      className={"cc-world cc-" + s.phase}
      style={{ "--teams": table.length }}
      aria-label="Castle Clash"
    >
      {final && <Fireworks />}
      {(lobby || board || final) && (
        <div className="cc-title">
          <h2>
            <Crown fill="#ffe081" />
            {final
              ? winners.map((t) => t.name).join(" & ") + (winners.length === 1 ? " wins!" : " share victory!")
              : board
                ? "Round " + (s.qIndex + 1) + " standings"
                : "Castle Clash"}
          </h2>
          <p>
            {lobby
              ? run
                ? ids.length + " joined · Build your kingdoms"
                : mine
                  ? "You’re on Team " + mine.name + "!"
                  : "Finding your kingdom…"
              : final
                ? complete + " of " + table.length + " castles completed"
                : table.map((t) => "#" + t.rank + " " + t.name).join(" · ")}
          </p>
        </div>
      )}
      <div className={"cc-lands cc-count-" + table.length}>
        {list.map((t) => (
          <Kingdom
            key={t.i}
            team={t}
            mine={mine === t}
            lobby={lobby}
            final={final}
            reveal={reveal}
            contributions={reveal ? s.result.correctIds.filter((id) => map[id] === t.i).length : 0}
            won={(board || reveal) && highest > 0 && highest === t.gain}
          >
            {lobby ? (
              <div
                className="cc-members"
                onDragOver={(e) => {
                  if (run) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  move(e.dataTransfer.getData("text/plain"), t.i);
                }}
              >
                {players
                  .filter((p) => p.state === "joined" && map[p.studentId] === t.i)
                  .map((p) => (
                    <div
                      key={p.studentId}
                      draggable={!!run}
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", p.studentId)}
                    >
                      {p.avatarUrl ? <img alt="" src={p.avatarUrl} /> : <b>{p.displayName[0]}</b>}
                      <span>{uid === p.studentId ? "You" : p.displayName}</span>
                      {run && (
                        <select
                          value={t.i}
                          aria-label={"Move " + p.displayName}
                          onChange={(e) => move(p.studentId, Number(e.target.value))}
                        >
                          {list.map((o) => (
                            <option key={o.i} value={o.i}>
                              {o.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                {!ids.some((id) => map[id] === t.i) && <p>Waiting for players</p>}
              </div>
            ) : board || final ? (
              <p className="cc-stat">{Math.round(t.accuracy * 100)}% correct</p>
            ) : null}
          </Kingdom>
        ))}
      </div>
      {lobby && (
        <footer>
          {run ? (
            <>
              <button onClick={() => reset(false)}>Auto-balance</button>
              <button onClick={() => reset(true)}>Shuffle</button>
              {new Set(ids.map((id) => map[id])).size < table.length && (
                <span>Each team needs a player.</span>
              )}
            </>
          ) : (
            <span>Waiting for your teacher to start…</span>
          )}
          <small>Average 60% correct to complete your castle. Points decide the winner.</small>
        </footer>
      )}
      {reveal && !run && (
        <footer role="status">
          {table
            .filter((t) => t.build.upgraded)
            .map((t) => (
              <span key={t.i}>
                {t.name} unlocked {levels[t.build.level]}!
              </span>
            ))}
          {mine && s.result.correctIds.includes(uid) && <span>You helped build your castle!</span>}
        </footer>
      )}
      {final && (
        <footer>
          {table.map((t) => (
            <span key={t.i}>
              {t.name} ★ {players.find((p) => p.studentId === t.members[0]?.studentId)?.displayName || "—"}
            </span>
          ))}
          <small>★ Top contributors</small>
        </footer>
      )}
    </section>
  );
}

export function BattleStudent({ session: s, players, uid, Round, Results, ...state }) {
  const [locked, setLocked] = useState(-1);
  const question = s.phase === "question";
  return (
    <div className={"cc-student cc-view-" + s.phase + (question && locked === s.qIndex ? " cc-locked" : "")}>
      <Castle s={s} players={players} uid={uid} />
      {question ? (
        <div className="cc-answer">
          <Round key={s.qIndex} {...state} session={s} uid={uid} onLock={setLocked} />
        </div>
      ) : (
        s.phase !== "lobby" && <Results session={s} players={players} uid={uid} />
      )}
    </div>
  );
}
