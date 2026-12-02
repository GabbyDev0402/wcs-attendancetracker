import React, { useState, useEffect } from "react";
import { Search, X, Loader2, Image as ImageIcon, Check } from "lucide-react";
import {
  QUICK_IMAGE_SEARCH_TOPICS,
  searchWikimediaImages
} from "../utils/imageSearchUtils";

/**
 * Reusable free Wikimedia Commons image search popup.
 * Every picked image is passed to `onSelectImage(item)` to be imported directly into R2.
 */
export default function ImageSearchModal({
  isOpen = false,
  onClose,
  onSelectImage,
  initialQuery = ""
}) {
  const [query, setQuery] = useState(initialQuery || "");
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [importingId, setImportingId] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg("");
    setImportingId("");
    if (initialQuery && !hasSearched) {
      setQuery(initialQuery);
    }
  }, [isOpen, initialQuery, hasSearched]);

  if (!isOpen) return null;

  const runSearch = async (termOverride = null) => {
    const targetQuery = String(termOverride !== null ? termOverride : query).trim();
    if (!targetQuery) return;
    if (termOverride !== null) setQuery(targetQuery);

    setIsSearching(true);
    setErrorMsg("");
    setHasSearched(true);
    try {
      const items = await searchWikimediaImages(targetQuery, { limit: 18, thumbWidth: 420 });
      setResults(items);
    } catch (err) {
      setErrorMsg(err?.message || "Could not load images. Please try again.");
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handlePickItem = async (item) => {
    if (!item || importingId) return;
    setImportingId(item.id);
    setErrorMsg("");
    try {
      await onSelectImage(item);
      if (onClose) onClose();
    } catch (err) {
      setErrorMsg(err?.message || "Could not add that picture. Try another one.");
    } finally {
      setImportingId("");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4 animate-fade-in"
      onClick={() => {
        if (!importingId && onClose) onClose();
      }}
    >
      <div
        className="relative w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl shadow-2xl animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-400">
              <ImageIcon className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white font-heading">
                Search Free Images
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click any picture to add it.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(importingId)}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search Controls */}
        <div className="px-5 sm:px-6 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    runSearch();
                  }
                }}
                placeholder="Type what you need (for example: solar system, volcano, plant cell)..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            <button
              type="button"
              disabled={isSearching || Boolean(importingId) || !query.trim()}
              onClick={() => runSearch()}
              className="inline-flex items-center space-x-1.5 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSearching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              <span>{isSearching ? "Searching..." : "Search"}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-400 mr-1">Try:</span>
            {QUICK_IMAGE_SEARCH_TOPICS.map((topic) => (
              <button
                key={topic}
                type="button"
                disabled={isSearching || Boolean(importingId)}
                onClick={() => runSearch(topic)}
                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-brand-50 dark:bg-slate-800 dark:hover:bg-brand-900/40 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-brand-300 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {topic}
              </button>
            ))}
          </div>

          {errorMsg && (
            <div className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Results Grid */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {isSearching ? (
            <div className="py-16 flex flex-col items-center justify-center space-y-2 text-slate-400 text-xs">
              <Loader2 className="h-7 w-7 animate-spin text-brand-500" />
              <span>Looking for free images...</span>
            </div>
          ) : results.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {results.map((item) => {
                const isPickingThis = importingId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={Boolean(importingId)}
                    onClick={() => handlePickItem(item)}
                    className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:border-brand-500 hover:ring-2 hover:ring-brand-500/30 text-left transition-all cursor-pointer disabled:opacity-70"
                  >
                    <div className="relative w-full aspect-[4/3] bg-slate-200/70 dark:bg-slate-900 overflow-hidden">
                      <img
                        src={item.thumbUrl}
                        alt={item.displayName}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                      {isPickingThis && (
                        <div className="absolute inset-0 bg-slate-950/65 flex flex-col items-center justify-center text-white text-xs font-bold gap-1.5">
                          <Loader2 className="h-5 w-5 animate-spin" />
                          <span>Saving...</span>
                        </div>
                      )}
                      {!isPickingThis && (
                        <div className="opacity-0 group-hover:opacity-100 absolute top-2 right-2 px-2 py-1 rounded-lg bg-brand-600 text-white text-[10px] font-bold shadow flex items-center gap-1 transition-opacity">
                          <Check className="h-3 w-3" />
                          <span>Use</span>
                        </div>
                      )}
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100 line-clamp-1">
                        {item.displayName}
                      </div>
                      {item.license && (
                        <div className="text-[10px] text-slate-400 truncate">
                          {item.license}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : hasSearched ? (
            <div className="py-14 text-center space-y-1.5 text-xs text-slate-400">
              <ImageIcon className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
              <div className="font-bold text-slate-700 dark:text-slate-300">
                No matching pictures found
              </div>
              <p>Try shorter words like "volcano", "frog", or "fraction".</p>
            </div>
          ) : (
            <div className="py-14 text-center space-y-1.5 text-xs text-slate-400">
              <Search className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
              <div className="font-bold text-slate-700 dark:text-slate-300">
                Search for a topic above
              </div>
              <p>Results save automatically with your work.</p>
            </div>
          )}
        </div>

        <div className="px-5 sm:px-6 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
          <span>Images from Wikimedia Commons</span>
          <button
            type="button"
            disabled={Boolean(importingId)}
            onClick={onClose}
            className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
