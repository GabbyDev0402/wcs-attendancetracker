import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Radio } from "lucide-react";
import { rtdb } from "../../../firebase/config";
import { enrolledTags, watchClassGames } from "../services/gamePlayerService";

function ClassGames({ membership }) {
  const [games, setGames] = useState([]);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => watchClassGames(rtdb, JSON.parse(membership), rows => {
    setNow(Date.now());
    setGames(rows);
  }, () => setFailed(true)), [membership]);
  useEffect(() => {
    const next = Math.min(...games.map(g => g.expiresAt.toMillis()).filter(t => t > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  }, [games, now]);
  return <>
    {failed && <p role="status" className="text-sm text-slate-600 dark:text-slate-300">Couldn’t check for live games. Refresh to reconnect.</p>}
    {games.filter(g => g.expiresAt.toMillis() > now).map(game =>
      <Link key={game.sessionId} to={`/student/live/${game.sessionId}`}
        className="flex flex-wrap items-center gap-4 rounded-3xl bg-linear-to-r from-indigo-800 to-brand-600 p-5 text-white shadow-md focus-visible:ring-4 focus-visible:ring-brand-300">
        <Radio className="size-9 shrink-0" />
        <div className="min-w-0 flex-1 basis-40 wrap-anywhere">
          <p className="text-xs font-bold uppercase tracking-wider text-teal-200">Live game in progress</p>
          <h2 className="font-heading text-xl font-bold">{game.title}</h2>
          <p className="text-sm">{game.className}</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 font-bold text-indigo-900">Join now <ArrowRight size={18} /></span>
      </Link>)}
  </>;
}

export default function LiveGameBanner({ user }) {
  const tags = enrolledTags(user?.enrolledClasses);
  if (!tags.length) return null;
  const membership = JSON.stringify(tags);
  return <ClassGames key={user.id + membership} membership={membership} />;
}
