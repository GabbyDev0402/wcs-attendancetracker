import { useCallback, useEffect, useRef, useState } from "react";
import { collection, doc, getDocFromServer, getDocs, onSnapshot } from "firebase/firestore";
import { db } from "../../../firebase/config";
import { currentAnswers, enrolledPlayers, hostAction } from "../services/gameSessionService";
import { useGameClock } from "./useGameClock";
import { useHostSound } from "./useHostSound";
import { automaticAction, remainingMs } from "../utils/sessionTiming";
import { enrollmentQuery, rosterRows } from "../services/gameRosterService";

const quotaMessage = "Firestore quota reached. The last action may be incomplete. Wait for service to resume, then check Game Library for an active session or saved report.";
const exhausted = error => error?.code === "resource-exhausted";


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
  const [quotaBlocked, setQuotaBlocked] = useState(false);
  const [failedVersion, setFailedVersion] = useState(null);
  const tag = session?.classTag;
  const active = session?.status === "active";
  const index = session?.phase === "question" ? session.qIndex : -1;

  useEffect(() => {
    const ref = doc(db, "gameSessions", id);
    let alive = true;
    const fail = err => alive && setFatal(exhausted(err) ? quotaMessage : "Couldn’t load the host console. Check your connection and teacher access.");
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
    const source = { id, classTag: tag };
    snapshots.current = source;
    const fail = err => alive && setFatal(exhausted(err) ? quotaMessage : "Couldn’t load questions or players. Reload to reconnect.");
    getDocFromServer(doc(ref, "private", "quiz")).then(snap => {
      if (alive && snap.exists()) { source.questions = snap.data().questions; setQuestions(source.questions); }
      else if (alive) fail();
    }).catch(fail);
    getDocs(enrollmentQuery(db, tag)).then(snap => {
      if (!alive) return;
      source.roster = rosterRows(snap);
      setRoster(source.roster);
    }).catch(err => {
      if (!alive) return;
      source.roster = null;
      setError(exhausted(err) ? quotaMessage : "Roster unavailable. Check the class assignment or reload.");
    });
    const stop = onSnapshot(collection(ref, "players"), { includeMetadataChanges: true }, snap => {
      source.players = snap.metadata.fromCache || snap.metadata.hasPendingWrites ? null : snap.docs.map(d => d.data());
      if (source.players) setPlayers(source.players);
    }, fail);
    return () => { alive = false; snapshots.current = null; stop(); };
  }, [id, tag, uid]);

  useEffect(() => {
    if (index < 0) return;
    return onSnapshot(
      currentAnswers(doc(db, "gameSessions", id), index),
      { includeMetadataChanges: true },
      snap => {
        const confirmed = snap.metadata.fromCache || snap.metadata.hasPendingWrites
          ? null : { qIndex: index, docs: snap.docs.map(d => d.data()) };
        if (snapshots.current?.id === id) snapshots.current.answers = confirmed;
        setAnswers({ id, index, count: snap.size, confirmed });
      },
      err => setError(exhausted(err) ? quotaMessage : "Live count unavailable. Reload to reconnect.")
    );
  }, [id, index]);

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
      const live = snapshots.current;
      const joined = action === "next" && live?.players && live.roster
        ? enrolledPlayers(live.roster, live.players) : undefined;
      await hostAction(db, uid, session, action, studentId, { ...live, joined });
      setQuotaBlocked(false);
      setFailedVersion(null);
    } catch (err) {
      if (["close", "score"].includes(action)) setFailedVersion(session.version);
      if (exhausted(err)) setQuotaBlocked(true);
      setError(exhausted(err) ? quotaMessage : err.code === "permission-denied" ? "Action denied. Check the published Game Maker rules and class access." : err.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [uid, session]);

  useEffect(() => {
    const action = automaticAction(session, seconds, offline || expired || offset === null ||
      busy || quotaBlocked || fatal || failedVersion === session?.version,
      answers?.id === id ? answers.confirmed : null);
    if (action) run(action);
  }, [offline, expired, offset, busy, quotaBlocked, fatal, failedVersion, session, seconds, run, answers, id]);

  return { ...sound, offset, session, questions, players, roster, seconds, expired, run, busy, error, fatal, offline,
    answered: answers?.id === id && answers.index === index ? answers.count : 0 };
}
