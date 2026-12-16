import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Gamepad2, Plus, Sparkle, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { confirmDialog, toast } from "../context/FeedbackContext";
import { db, rtdb } from "../firebase/config";
import { getAssignedGameClasses } from "../features/gameMaker/utils/classIdentity";
import { changeLibraryGame } from "../features/gameMaker/services/gameLibraryService";
import { pruneExpiredRtdbSessions } from "../features/gameMaker/services/gameSessionService";
import { flushPendingReports } from "../features/gameMaker/services/gameReportOutbox";
import { useGameLibrary } from "../features/gameMaker/hooks/useGameLibrary";
import GameCard from "../features/gameMaker/components/GameCard";
import HostSetup, { ActiveLobbies } from "../features/gameMaker/components/HostSetup";
import GameLibraryFilters from "../features/gameMaker/components/GameLibraryFilters";

const emptyFilters = { search: "", subject: "", classTag: "" };

function EmptyLibrary() {
  return (
    <div className="flex flex-col items-center px-5 py-16 text-center sm:py-24">
      <div aria-hidden="true" className="relative mb-7 flex h-28 w-48 items-center justify-center">
        <Sparkle className="absolute right-1 top-1 size-5 fill-amber-300 text-amber-400" />
        <Sparkle className="absolute bottom-2 left-1 size-3 fill-brand-300 text-brand-400" />
        <div className="absolute -rotate-12 -translate-x-5 rounded-2xl bg-teal-600 p-4 text-white shadow-md"><Check className="size-11" /></div>
        <div className="absolute rotate-12 translate-x-5 rounded-2xl bg-rose-500 p-4 text-white shadow-md"><X className="size-11" /></div>
        <div className="relative grid h-24 w-20 place-items-center rounded-2xl border-4 border-white bg-gradient-to-br from-brand-400 to-brand-700 font-heading text-5xl font-bold text-white shadow-lg dark:border-slate-800">?</div>
      </div>
        <h2 className="font-heading text-xl font-bold">Create your first live quiz</h2>
      <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500 dark:text-slate-400">
        Mix multiple choice and true or false questions, then preview the quiz as a student.
      </p>
    </div>
  );
}

export default function GameMaker() {
  const { user } = useAuth();
  const [filters, setFilters] = useState(emptyFilters);
  const [busy, setBusy] = useState(false);
  const [hosting, setHosting] = useState(null);
  const { games, loading, error, refresh, next, loadMore } = useGameLibrary(user.id, filters);
  const classes = getAssignedGameClasses(user.id, user.assignments);
  const classNames = new Map(classes.map((item) => [item.classTag, item.className]));
  const subjects = [...new Set([...(user.assignments || []).map((a) => a.subject), ...games.map((g) => g.subject), filters.subject].filter(Boolean))].sort();

  useEffect(() => {
    if (!user?.id) return;
    flushPendingReports(db, user.id).catch(() => {});
    pruneExpiredRtdbSessions(rtdb, user.id).catch(() => {});
  }, [user?.id]);

  async function handleAction(game, action) {
    if (busy) return;
    if (action === "host") return setHosting(game);
    if (action === "delete" && !await confirmDialog({
      title: "Delete game?",
      message: `Delete “${game.title || "Untitled quiz"}” from your library? Completed game reports will remain available. This cannot be undone.`,
      confirmText: "Delete game",
    })) return;
    setBusy(true);
    try {
      await changeLibraryGame(db, user.id, game, action);
      if (action === "duplicate") setFilters(emptyFilters);
      toast.success(action === "duplicate" ? "Game duplicated." : "Game deleted.");
      refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto w-full max-w-6xl space-y-6 text-slate-900 dark:text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-3 font-heading text-2xl font-bold">
          <span className="rounded-xl bg-brand-100 p-2 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"><Gamepad2 className="size-6" /></span>
          Game Library
        </h1>
        <Link to="/teacher/game-maker/reports" className="ml-auto rounded-xl border border-slate-400/40 px-4 py-2.5 text-sm font-semibold hover:bg-brand-500/10">Game reports</Link>
        <Link to="/teacher/game-maker/new" className="flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
          <Plus className="size-4" />Create Game
        </Link>
      </header>
      <ActiveLobbies hostId={user.id} />
      {hosting && <HostSetup game={hosting} classes={classes} hostId={user.id} close={() => setHosting(null)} />}
      <GameLibraryFilters {...{ filters, setFilters, subjects, classes, refresh, loading }} />
      <div aria-busy={loading} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {games.map((game) => <GameCard key={game.id} {...{ game, classNames, busy }} onAction={handleAction} />)}
        {loading && !games.length && [1, 2, 3].map((id) => <div key={id} className="h-56 rounded-2xl bg-slate-200 motion-safe:animate-pulse dark:bg-slate-800" />)}
      </div>
      {error ? (
        <div role="alert" className="py-12 text-center">
          <p>{error.code === "permission-denied" ? "This account can’t access the game library." : "Couldn’t load your games."}</p>
          <button className="mt-3 font-semibold text-brand-600 dark:text-brand-300" onClick={refresh}>Try again</button>
        </div>
      ) : !loading && !games.length && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {Object.values(filters).some(Boolean) ? (
            <div className="py-16 text-center">
              <h2 className="font-heading text-xl font-bold">No matching games</h2>
              <button className="mt-3 font-semibold text-brand-600 dark:text-brand-300" onClick={() => setFilters(emptyFilters)}>Clear filters</button>
            </div>
          ) : <EmptyLibrary />}
        </div>
      )}
      {(next || (loading && games.length > 0)) && <button disabled={loading} className="mx-auto block rounded-xl border border-slate-300 px-4 py-2 text-sm dark:border-slate-700" onClick={loadMore}>{loading ? "Loading…" : "Load more"}</button>}
    </section>
  );
}
