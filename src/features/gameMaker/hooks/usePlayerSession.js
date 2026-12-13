import { useEffect, useState } from "react";
import { collection, doc, getDocFromServer, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../../../firebase/config";
import { useGameClock } from "./useGameClock";
import { joinSession } from "../services/gamePlayerService";

export function usePlayerSession(id, uid) {
  const [session, setSession] = useState(null);
  const [me, setMe] = useState(null);
  const [players, setPlayers] = useState([]);

  const [offline, setOffline] = useState(true);
  const [failure, setFailure] = useState("");
  const clock = useGameClock(id, uid, session, offline);
  const phase = failure || clock.expired ? null : session?.phase;
  const podium = phase === "finished" ? session.standings.slice(0, 3).map(r => r.studentId).join("/") : "";

  useEffect(() => {
    let alive = true;
    const stops = [];
    const ref = doc(db, "gameSessions", id);
    const fail = () => {
      if (alive) setFailure("This game has ended or is no longer available to your account.");
    };
    joinSession(db, id, uid).then(player => {
      if (!alive) return;
      setMe(player);
      stops.push(onSnapshot(ref, { includeMetadataChanges: true }, snap => {
        if (!alive) return;
        setOffline(snap.metadata.fromCache);
        if (snap.metadata.fromCache) return;
        if (!snap.exists() || snap.data().status === "abandoned") return fail();
        setSession(snap.data());
      }, fail));
      stops.push(onSnapshot(doc(ref, "players", uid), snap => {
        if (alive && snap.data()?.state === "removed") setFailure("Your teacher removed you from this game.");
      }, fail));
    }).catch(err => {
      if (!alive) return;
      if (err.code === "permission-denied") fail();
      else setFailure(err.code ? "Couldn’t connect to your game. Check your connection and retry." : err.message);
    });
    return () => { alive = false; stops.forEach(stop => stop()); };
  }, [id, uid]);

  useEffect(() => {
    const ref = collection(db, "gameSessions", id, "players");
    if (phase === "lobby") {
      // The lobby list becomes unreadable when the teacher opens a question.
      return onSnapshot(query(ref, where("state", "==", "joined")),
        snap => setPlayers(snap.docs.map(d => d.data())), () => setPlayers([]));
    }
    if (!podium) return;
    let alive = true;
    Promise.all(podium.split("/").map(studentId =>
      getDocFromServer(doc(ref, studentId)).then(snap => snap.data()).catch(() => null)
    )).then(rows => { if (alive) setPlayers(rows.filter(Boolean)); });
    return () => { alive = false; };
  }, [id, phase, podium]);

  return { session, me, players, ...clock, failure: failure || (clock.expired ? "This session has expired. Return to the dashboard for the next game." : "") };
}
