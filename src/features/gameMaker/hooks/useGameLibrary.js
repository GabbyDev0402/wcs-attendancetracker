import { cachedQuery, invalidateCache } from "../../../utils/firestoreCache";
import { useEffect, useState } from "react";
import { db } from "../../../firebase/config";
import { fetchGames } from "../services/gameLibraryService";

export function useGameLibrary(ownerId, { search, subject, classTag }) {
  const [prefix, setPrefix] = useState("");
  const [reload, setReload] = useState(0);
  const [cursor, setCursor] = useState(null);
  const [page, setPage] = useState({ games: [], loading: true });

  useEffect(() => {
    const timer = setTimeout(() => setPrefix(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const key = JSON.stringify([ownerId, prefix, subject, classTag, reload]);
  const after = cursor?.key === key ? cursor.next : null;
  useEffect(() => {
    let current = true;
    setPage((prev) => ({ games: after ? prev.games : [], loading: true, key }));
    cachedQuery("game-library:" + key + ":" + (after?.id ?? ""),
      () => fetchGames(db, ownerId, { search: prefix, subject, classTag }, after), { ttlMs: 2 * 60 * 1000 })
      .then(({ games, next }) => {
        if (current) setPage((prev) => ({
          key, games: after ? [...prev.games, ...games] : games, next, loading: false,
        }));
      })
      .catch((error) => {
        if (current) setPage((prev) => ({ ...prev, loading: false, error }));
      });
    return () => { current = false; };
  }, [ownerId, prefix, subject, classTag, after, key]);

  return {
    ...page,
    games: page.key === key ? page.games : [],
    loading: page.loading || page.key !== key || search !== prefix,
    loadMore: () => setCursor({ key, next: page.next }),
    refresh: () => {
      invalidateCache("game-library:");
      setReload((value) => value + 1);
    },
  };
}
