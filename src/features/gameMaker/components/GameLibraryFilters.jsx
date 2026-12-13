import { RefreshCw, Search } from "lucide-react";

const input = "w-full min-w-0 rounded-xl border border-slate-200 bg-white py-2.5 px-3 text-sm shadow-xs dark:border-slate-700 dark:bg-slate-900 focus:outline-2 focus:outline-brand-500";

export default function GameLibraryFilters({ filters, setFilters, subjects, classes, refresh, loading }) {
  const change = (event) => setFilters({ ...filters, [event.target.name]: event.target.value });
  return (
    <div className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto]">
      <label className="relative col-span-3 sm:col-span-1">
        <Search className="absolute left-3 top-3 size-4 text-slate-400" />
        <input type="search" name="search" aria-label="Search by title prefix" maxLength={120}
          className={input + " pl-10"} placeholder="Search by title…" value={filters.search} onChange={change} />
      </label>
      <select aria-label="Subject" name="subject" className={input} value={filters.subject} onChange={change}>
        <option value="">All subjects</option>
        {subjects.map((subject) => <option key={subject}>{subject}</option>)}
      </select>
      <select aria-label="Class" name="classTag" className={input} value={filters.classTag} onChange={change}>
        <option value="">All classes</option>
        {classes.map(({ classTag, className }) => <option key={classTag} value={classTag}>{className}</option>)}
      </select>
      <button type="button" className={input + " cursor-pointer hover:text-brand-500"} aria-label="Refresh library"
        title="Refresh library" onClick={refresh} disabled={loading}>
        <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
      </button>
    </div>
  );
}
