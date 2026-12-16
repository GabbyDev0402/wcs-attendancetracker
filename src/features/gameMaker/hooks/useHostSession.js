import { useCallback, useEffect, useRef, useState } from "react";
import { get as rtdbGet, onValue, ref as rtdbRef, update as rtdbUpdate } from "firebase/database";
import { db, rtdb } from "../../../firebase/config";
import { enrolledPlayers, hostAction } from "../services/gameSessionService";
import { useGameClock } from "./useGameClock";
import { useHostSound } from "./useHostSound";
import { automaticAction, remainingMs } from "../utils/sessionTiming";
import { enrollmentQuery, rosterRows } from "../services/gameRosterService";
import { getDocsWithCacheFallback, saveCachedRoster } from "../utils/firestoreFallback";
import {
  hydrateRtdbAnswers,
  hydrateRtdbPlayers,
  hydrateRtdbQuestion,
  hydrateRtdbSession,
  toArray,
} from "../utils/rtdbAdapter";

export function useHostSession(id, uid) {
  const [session, setSession] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [players, setPlayers] = useState([]);
  const [roster, setRoster] = useState([]);
  const [answers, setAnswers] = useState(null);

  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fatal, setFatal] = useState("");
  const [cached, setOffline] = useState(true);
  const { offset, expired, offline } = useGameClock(id, uid, session, cached);
  const inFlight = useRef(false);
  const snapshots = useRef(null);
  const [failedVersion, setFailedVersion] = useState(null);
  const tag = session?.classTag;
  const active = session?.status === "active";
  const index = session?.phase === "question" ? session.qIndex : -1;

  useEffect(() => {
    let alive = true;
    const fail = () =>
      alive && setFatal("Couldn’t load the host console. Check your connection and teacher access.");
    const stop = onValue(
      rtdbRef(rtdb, `liveSessions/${id}/state`),
      (snap) => {
        if (!alive) return;
        setOffline(false);
        const val = snap.val();
        if (!val) return fail();
        const hydrated = hydrateRtdbSession(val, id);
        if (hydrated?.hostId !== uid) return fail();
        setSession(hydrated);
      },
      fail,
    );
    return () => {
      alive = false;
      stop();
    };
  }, [id, uid]);

  useEffect(() => {
    if (!tag) return;
    let alive = true;
    const source = { id, classTag: tag };
    snapshots.current = source;
    const fail = () => alive && setFatal("Couldn’t load questions or players. Reload to reconnect.");

    rtdbGet(rtdbRef(rtdb, `liveSessions/${id}/private/quiz`))
      .then((snap) => {
        if (!alive) return;
        if (snap.exists()) {
          source.questions = toArray(snap.val()?.questions).map(hydrateRtdbQuestion);
          setQuestions(source.questions);
        } else {
          fail();
        }
      })
      .catch(fail);

    const stopRoster = onValue(
      rtdbRef(rtdb, `liveSessions/${id}/roster`),
      (snap) => {
        if (!alive) return;
        const rows = Object.values(snap.val() || {}).filter(Boolean);
        source.roster = rows;
        setRoster(rows);
      },
      () => {},
    );

    // Opportunistically refresh roster from Firestore so newly enrolled students can join.
    getDocsWithCacheFallback(enrollmentQuery(db, tag))
      .then((snap) => {
        if (!alive) return;
        const rows = rosterRows(snap);
        if (!rows.length) return;
        saveCachedRoster(tag, rows);
        source.roster = rows;
        setRoster(rows);
        const patch = Object.fromEntries(
          rows.map((s) => [
            `liveSessions/${id}/roster/${s.studentId}`,
            { studentId: s.studentId, displayName: s.displayName, avatarUrl: s.avatarUrl ?? null },
          ]),
        );
        rtdbUpdate(rtdbRef(rtdb), patch).catch(() => {});
      })
      .catch(() => {
        // RTDB already holds the launch-time roster; stay resilient during Firestore blackouts.
      });

    const stopPlayers = onValue(
      rtdbRef(rtdb, `liveSessions/${id}/players`),
      (snap) => {
        if (!alive) return;
        const list = hydrateRtdbPlayers(snap.val());
        source.players = list;
        setPlayers(list);
      },
      fail,
    );

    return () => {
      alive = false;
      snapshots.current = null;
      stopRoster();
      stopPlayers();
    };
  }, [id, tag, uid]);

  useEffect(() => {
    if (index < 0) return;
    return onValue(
      rtdbRef(rtdb, `liveSessions/${id}/answers/${index}`),
      (snap) => {
        const docs = hydrateRtdbAnswers(snap.val(), index);
        const confirmed = { qIndex: index, docs };
        if (snapshots.current?.id === id) snapshots.current.answers = confirmed;
        setAnswers({ id, index, count: docs.length, confirmed });
      },
      () => setError("Live count unavailable. Reload to reconnect."),
    );
  }, [id, index]);

  useEffect(() => {
    if (!active || index < 0 || expired) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [active, index, expired]);

  const seconds =
    index < 0 || !session?.questionStartedAt
      ? 0
      : Math.ceil(
          remainingMs(
            session.questionStartedAt.toMillis(),
            session.activeQuestion.durationSec,
            now,
            offset,
          ) / 1000,
        );
  const sound = useHostSound(session, seconds, offline || expired || offset === null);

  const run = useCallback(
    async (action, studentId) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setError("");
      try {
        const live = snapshots.current;
        const joined =
          action === "next" && live?.players && live.roster
            ? enrolledPlayers(live.roster, live.players)
            : undefined;
        await hostAction(db, uid, session, action, studentId, { ...live, joined, offset }, rtdb);
        setFailedVersion(null);
      } catch (err) {
        if (["close", "score"].includes(action)) setFailedVersion(session.version);
        const code = String(err?.code || err?.message || "");
        setError(
          code.includes("PERMISSION_DENIED") || err?.code === "permission-denied"
            ? "Action denied. Check the published Game Maker rules and class access."
            : err.message,
        );
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [uid, session, offset],
  );

  useEffect(() => {
    const action = automaticAction(
      session,
      seconds,
      offline || expired || offset === null || busy || fatal || failedVersion === session?.version,
      answers?.id === id ? answers.confirmed : null,
    );
    if (action) run(action);
  }, [offline, expired, offset, busy, fatal, failedVersion, session, seconds, run, answers, id]);

  return {
    ...sound,
    offset,
    session,
    questions,
    players,
    roster,
    seconds,
    expired,
    run,
    busy,
    error,
    fatal,
    offline,
    answered: answers?.id === id && answers.index === index ? answers.count : 0,
  };
}
