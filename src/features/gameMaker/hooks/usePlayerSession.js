import { useEffect, useState, useRef } from "react";
import { onValue, ref as rtdbRef } from "firebase/database";
import { rtdb } from "../../../firebase/config";
import { useGameClock } from "./useGameClock";
import { joinSession } from "../services/gamePlayerService";
import { hydrateRtdbPlayers, hydrateRtdbSession } from "../utils/rtdbAdapter";

export function usePlayerSession(id, uid) {
  const [session, setSession] = useState(null);
  const [me, setMe] = useState(null);
  const [players, setPlayers] = useState([]);
  const known = useRef(new Map());

  const [offline, setOffline] = useState(true);
  const [failure, setFailure] = useState("");
  const clock = useGameClock(id, uid, session, offline);
  const phase = failure || clock.expired ? null : session?.phase;
  const raceIds =
    session?.mode === "speed_race" && phase && phase !== "lobby"
      ? [...new Set([...session.eligiblePlayerIds, ...session.standings.map((r) => r.studentId)])].join("/")
      : "";
  const podium =
    raceIds ||
    (phase === "finished" || (session?.mode && phase === "leaderboard")
      ? session.standings.slice(0, session.mode ? 50 : 3).map((r) => r.studentId).join("/")
      : "");

  useEffect(() => {
    let alive = true;
    const stops = [];
    const fail = () => {
      if (alive) setFailure("This game has ended or is no longer available to your account.");
    };

    joinSession(rtdb, id, uid)
      .then((player) => {
        if (!alive) return;
        setMe(player);
        stops.push(
          onValue(
            rtdbRef(rtdb, `liveSessions/${id}/state`),
            (snap) => {
              if (!alive) return;
              setOffline(false);
              const hydrated = hydrateRtdbSession(snap.val(), id);
              if (!hydrated || hydrated.status === "abandoned") return fail();
              setSession(hydrated);
            },
            fail,
          ),
        );
        stops.push(
          onValue(
            rtdbRef(rtdb, `liveSessions/${id}/players/${uid}`),
            (snap) => {
              if (alive && snap.val()?.state === "removed") {
                setFailure("Your teacher removed you from this game.");
              }
            },
            fail,
          ),
        );
      })
      .catch((err) => {
        if (!alive) return;
        const code = String(err?.code || err?.message || "");
        if (code.includes("PERMISSION_DENIED") || err?.code === "permission-denied") fail();
        else setFailure(err.code ? "Couldn’t connect to your game. Check your connection and retry." : err.message);
      });

    return () => {
      alive = false;
      stops.forEach((stop) => stop());
    };
  }, [id, uid]);

  const needPlayers = phase === "lobby" || Boolean(podium);
  useEffect(() => {
    if (!needPlayers) return;
    return onValue(
      rtdbRef(rtdb, `liveSessions/${id}/players`),
      (snap) => {
        const rows = hydrateRtdbPlayers(snap.val());
        known.current = new Map(rows.map((p) => [p.studentId, p]));
        setPlayers(rows);
      },
      () => setPlayers([]),
    );
  }, [id, needPlayers]);

  return {
    session,
    me,
    players,
    ...clock,
    failure: failure || (clock.expired ? "This session has expired. Return to the dashboard for the next game." : ""),
  };
}
