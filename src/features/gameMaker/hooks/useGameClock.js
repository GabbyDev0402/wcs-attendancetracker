import { useEffect, useState } from "react";
import { doc } from "firebase/firestore";
import { db } from "../../../firebase/config";
import { clockOffset } from "../services/gameSessionService";

export function useGameClock(id, uid, session, offline) {
  const [offset, setOffset] = useState(null);
  const [expired, setExpired] = useState(false);
  const [disconnected, setDisconnected] = useState(() => !navigator.onLine);
  const expiry = session?.status === "active" ? session.expiresAt.toMillis() : null;
  useEffect(() => {
    const down = () => setDisconnected(true);
    const up = () => setDisconnected(false);
    window.addEventListener("offline", down);
    window.addEventListener("online", up);
    return () => {
      window.removeEventListener("offline", down);
      window.removeEventListener("online", up);
    };
  }, []);

  useEffect(() => {
    if (!expiry || offline || disconnected || expired) return;
    let alive = true;
    const started = Date.now();
    clockOffset(doc(db, "gameSessions", id), uid).then(ms => {
      // A delayed connection can distort the midpoint estimate.
      if (alive) setOffset(previous => Date.now() - started < 5000 ? ms : previous ?? 0);
    }).catch(() => { if (alive) setOffset(previous => previous ?? 0); });
    return () => { alive = false; };
  }, [id, uid, expiry, offline, disconnected, expired]);

  useEffect(() => {
    if (!expiry || offset === null) return;
    const timer = setTimeout(() => setExpired(true), Math.max(0, expiry - Date.now() - offset));
    return () => clearTimeout(timer);
  }, [expiry, offset]);

  return { offset, expired: !!expiry && expired, offline: offline || disconnected };
}
