import { useEffect, useState } from "react";
import { onValue, ref as rtdbRef } from "firebase/database";
import { rtdb } from "../../../firebase/config";

export function useGameClock(id, uid, session, offline) {
  const [offset, setOffset] = useState(0);
  const [expired, setExpired] = useState(false);
  const [rtdbConnected, setRtdbConnected] = useState(true);
  const [disconnected, setDisconnected] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const expiry = session?.status === "active" && session.expiresAt ? session.expiresAt.toMillis() : null;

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
    let alive = true;
    const stopOffset = onValue(rtdbRef(rtdb, ".info/serverTimeOffset"), (snap) => {
      if (!alive) return;
      const val = snap.val();
      if (typeof val === "number" && Number.isFinite(val)) {
        setOffset(val);
      }
    });

    let disconnectTimer = null;
    const stopConn = onValue(rtdbRef(rtdb, ".info/connected"), (snap) => {
      if (!alive) return;
      const isConnected = !!snap.val();
      clearTimeout(disconnectTimer);
      if (isConnected) {
        setRtdbConnected(true);
      } else {
        // Brief grace period avoids flickering "Reconnecting..." during initial WS handshake.
        disconnectTimer = setTimeout(() => {
          if (alive) setRtdbConnected(false);
        }, 1500);
      }
    });

    return () => {
      alive = false;
      clearTimeout(disconnectTimer);
      stopOffset();
      stopConn();
    };
  }, [id, uid]);

  useEffect(() => {
    if (!expiry || offset === null) return;
    const timer = setTimeout(() => setExpired(true), Math.max(0, expiry - Date.now() - offset));
    return () => clearTimeout(timer);
  }, [expiry, offset]);

  return {
    offset,
    expired: !!expiry && expired,
    offline: Boolean(offline || disconnected || !rtdbConnected),
  };
}
