import { useCallback, useEffect, useRef, useState } from "react";
import { collection, doc, getDocFromServer, onSnapshot } from "firebase/firestore";
import { db } from "../../../firebase/config";
import { currentAnswers, hostAction } from "../services/gameSessionService";
import { useGameClock } from "./useGameClock";
import { useHostSound } from "./useHostSound";
import { automaticAction, remainingMs } from "../utils/sessionTiming";
import { getGameRoster } from "../services/gameRosterService";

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
  const [failedVersion, setFailedVersion] = useState(null);
  const tag = session?.classTag;
  const index = session?.phase === "question" ? session.qIndex : -1;

  useEffect(() => {
    const ref = doc(db, "gameSessions", id);
    let alive = true;
    const fail = () => alive && setFatal("Couldn’t load the host console. Check your connection and teacher access.");
    const stop = onSnapshot(ref, { includeMetadataChanges: true }, snap => {
      if (snap.metadata.hasPendingWrites) return;
      setOffline(snap.metadata.fromCache);
      if (snap.metadata.fromCache) return;
      if (snap.data()?.hostId !== uid) return fail();
      setSession({ ...snap.data(), id });
    }, fail);
    return () => { alive = false; stop(); };
  }, [id, uid]);

  useEffect(() => {
    if (!tag) return;
    const ref = doc(db, "gameSessions", id);
    let alive = true;
    const fail = () => alive && setFatal("Couldn’t load questions or players. Reload to reconnect.");
    getDocFromServer(doc(ref, "private", "quiz")).then(snap => {
      if (alive && snap.exists()) setQuestions(snap.data().questions);
      else if (alive) fail();
    }).catch(fail);
    getGameRoster(db, uid, tag).then(rows => { if (alive) setRoster(rows); })
      .catch(() => { if (alive) setError("Roster unavailable. Check the class assignment or reload."); });
    const stop = onSnapshot(collection(ref, "players"), snap => setPlayers(snap.docs.map(d => d.data())), fail);
    return () => { alive = false; stop(); };
  }, [id, tag, uid]);

  useEffect(() => {
    if (index < 0) return;
    return onSnapshot(currentAnswers(doc(db, "gameSessions", id), index),
      snap => setAnswers({ index, count: snap.size }),
      () => setError("Live count unavailable. Reload to reconnect."));
  }, [id, index]);

  const active = session?.status === "active";
  useEffect(() => {
    if (!active || index < 0 || expired) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [active, index, expired]);
  const seconds = index < 0 ? 0 : Math.ceil(remainingMs(session.questionStartedAt.toMillis(),
    session.activeQuestion.durationSec, now, offset) / 1000);
  const sound = useHostSound(session, seconds, offline || expired || offset === null);

  const run = useCallback(async (action, studentId) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await hostAction(db, uid, session, action, studentId);
      setFailedVersion(null);
    } catch (err) {
      if (["close", "score"].includes(action)) setFailedVersion(session.version);
      setError(err.code === "permission-denied" ? "Action denied. Check the published Game Maker rules and class access." : err.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [uid, session]);

  useEffect(() => {
    const action = automaticAction(session, seconds, offline || expired || offset === null ||
      busy || fatal || failedVersion === session?.version);
    if (action) run(action);
  }, [offline, expired, offset, busy, fatal, failedVersion, session, seconds, run]);

  return { ...sound, offset, session, questions, players, roster, seconds, expired, run, busy, error, fatal, offline,
    answered: answers?.index === index ? answers.count : 0 };
}
