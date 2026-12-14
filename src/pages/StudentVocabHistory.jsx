import React, { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { db } from "../firebase/config";
import { collection, query, where, getDocs } from "firebase/firestore";
import { studentClassSessions } from "../utils/studentSessionCache";
import { cachedQuery } from "../utils/firestoreCache";
import RichTextDisplay from "../components/RichTextDisplay";
import VocabGradingGuide from "../components/VocabGradingGuide";
import { isRichTextEmpty } from "../utils/richTextUtils";
import {
  getVocabGradeConfig,
  normalizeVocabSentenceStatus
} from "../utils/vocabGradingUtils";
import { 
  ArrowLeft, 
  BookOpen,
  History, 
  CheckCircle, 
  Clock, 
  AlertTriangle, 
  Lock, 
  MessageSquare,
  Lightbulb,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  XCircle
} from "lucide-react";

export default function StudentVocabHistory() {
  const { classId: rawClassParam } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const todayStr = new Date().toLocaleDateString("en-CA");

  // Safe helper to normalize vocabularyWords into an array of strings
  const parseVocabArray = (rawVocab) => {
    if (Array.isArray(rawVocab)) return rawVocab.filter(Boolean);
    if (typeof rawVocab === "string" && rawVocab.trim()) {
      return rawVocab.split(",").map(w => w.trim()).filter(Boolean);
    }
    return [];
  };

// Sub-Component for Collapsible Accordion History Cards
function HistoryCardItem({ session, submission, wordsList, sessionDate }) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="bg-slate-50/50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 rounded-2xl transition-all shadow-2xs overflow-hidden">
      {/* Card Header Bar (Always Visible & Clickable) */}
      <div
        onClick={() => setIsExpanded(!isExpanded)}
        className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 cursor-pointer hover:bg-slate-100/50 dark:hover:bg-slate-800/70 transition-colors select-none"
      >
        <div className="space-y-1">
          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
            <span className="text-xs font-bold text-teal-600 dark:text-teal-400 uppercase tracking-wider">
              {session.gradeLevel || session.grade || "Classroom"} — {session.subject || "Subject"}
            </span>
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
              📅 Date: {sessionDate}
            </span>
          </div>
          {session.topic && (
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Lesson Topic: {session.topic}
            </h3>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {submission ? (() => {
            const vocabGradeCfg = submission.status === "graded" ? getVocabGradeConfig(submission.letterGrade) : null;
            return (
              <>
                {vocabGradeCfg && (
                  <span className={`inline-flex items-center px-3 py-1 rounded-xl text-xs font-black border shrink-0 ${vocabGradeCfg.badgeClass}`}>
                    Grade: {vocabGradeCfg.grade} · {vocabGradeCfg.shortLabel}
                  </span>
                )}
                <span className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-xl text-xs font-bold shrink-0 ${
                  submission.status === "graded"
                    ? "bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800"
                    : "bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-100 dark:border-amber-800"
                }`}>
                  {submission.status === "graded" ? <CheckCircle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                  <span className="capitalize">{submission.status === "graded" ? "Graded & Reviewed" : "Pending Review"}</span>
                </span>
              </>
            );
          })() : (
            <span className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-xl text-xs font-bold shrink-0 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 border border-red-200 dark:border-red-800">
              <AlertTriangle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
              <span>⚠️ Missed Deadline</span>
            </span>
          )}

          <button
            type="button"
            className="inline-flex items-center space-x-1.5 text-xs font-bold text-teal-600 dark:text-teal-400 hover:text-teal-700 dark:hover:text-teal-300 bg-white dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs transition-colors shrink-0"
          >
            <span>{isExpanded ? "Hide Details" : "View Details"}</span>
            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Expanded Accordion Content */}
      {isExpanded && (
        <div className="px-5 pb-6 pt-3 border-t border-slate-200/60 dark:border-slate-700/60 space-y-5 animate-fade-in">
          {/* Assigned Vocabulary Words */}
          {wordsList.length > 0 && (
            <div>
              <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2">
                Assigned Vocabulary Words
              </label>
              <div className="flex flex-wrap gap-2">
                {wordsList.map((word, idx) => (
                  <span
                    key={idx}
                    className="px-3 py-1 rounded-xl bg-teal-50 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 font-bold text-xs border border-teal-100 dark:border-teal-800/60 shadow-2xs"
                  >
                    {word}
                  </span>
                ))}
              </div>
            </div>
          )}

          {submission ? (
            /* Read-only Submitted View */
            <div className="space-y-4 pt-1">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-2">
                  Your Submitted Sentences
                </label>
                {Array.isArray(submission.sentences) ? (
                  <div className="space-y-3">
                    {submission.sentences.map((item, idx) => {
                      const st = normalizeVocabSentenceStatus(item?.status);
                      const isCopiedWrong = st === "copied_wrong";
                      const isNeedsReview = st === "needs_review";
                      const isCorrect = st === "correct" || (submission.status === "graded" && !submission.letterGrade && st === "pending");
                      const hasNote = (isNeedsReview || isCopiedWrong) && item?.correction && !isRichTextEmpty(item.correction);

                      return (
                        <div
                          key={idx}
                          className={`p-4 rounded-2xl border transition-colors space-y-1.5 ${
                            isCopiedWrong
                              ? "bg-rose-50/90 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700/80 shadow-2xs"
                              : isNeedsReview
                              ? "bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/80 shadow-2xs"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                              Word: <strong className="text-teal-600 dark:text-teal-400 font-black">{item.word}</strong>
                            </span>
                            {submission.status === "graded" && (
                              isCopiedWrong ? (
                                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700">
                                  <XCircle className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                                  <span>Copied / Wrong</span>
                                </span>
                              ) : isNeedsReview ? (
                                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                                  <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                                  <span>Needs Review</span>
                                </span>
                              ) : isCorrect ? (
                                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700">
                                  <CheckCircle className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                  <span>Correct</span>
                                </span>
                              ) : null
                            )}
                          </div>
                          <div className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                            <RichTextDisplay content={item?.sentence || ""} />
                          </div>

                          {hasNote && (
                            <div
                              className={`mt-2.5 p-3 rounded-xl border space-y-1 ${
                                isCopiedWrong
                                  ? "bg-rose-100/80 dark:bg-rose-900/50 border-rose-300/80 dark:border-rose-700/80 text-rose-900 dark:text-rose-100"
                                  : "bg-amber-100/80 dark:bg-amber-900/50 border-amber-300/80 dark:border-amber-700/80 text-amber-900 dark:text-amber-100"
                              }`}
                            >
                              <div
                                className={`flex items-center space-x-1.5 text-xs font-bold ${
                                  isCopiedWrong
                                    ? "text-rose-800 dark:text-rose-200"
                                    : "text-amber-800 dark:text-amber-200"
                                }`}
                              >
                                <Lightbulb
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    isCopiedWrong
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-amber-600 dark:text-amber-400"
                                  }`}
                                />
                                <span>Teacher Note / Correction:</span>
                              </div>
                              <RichTextDisplay content={item.correction} className="text-xs pl-5" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                    <RichTextDisplay content={submission.sentences || ""} />
                  </div>
                )}
              </div>

              {submission.feedback && !isRichTextEmpty(submission.feedback) ? (
                <div className="p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/50 space-y-2">
                  <div className="flex items-center space-x-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    <MessageSquare className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Teacher Feedback:</span>
                  </div>
                  <RichTextDisplay content={submission.feedback} className="text-xs text-emerald-700 dark:text-emerald-200 pl-6" />
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">No feedback provided yet. Your teacher will review your sentences shortly.</p>
              )}
            </div>
          ) : (
            /* Locked View for Missed Deadline */
            <div className="space-y-4 pt-1">
              <div>
                <label className="block text-[10px] font-bold text-red-500 dark:text-red-400 uppercase tracking-wider mb-1.5 flex items-center space-x-1">
                  <Lock className="h-3 w-3" />
                  <span>Submission Locked (Deadline Passed)</span>
                </label>
                <textarea
                  rows={3}
                  disabled={true}
                  value=""
                  placeholder="Submission locked: The deadline for this assignment has passed."
                  className="w-full text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-2xl p-4 bg-slate-100 dark:bg-slate-800/50 cursor-not-allowed opacity-60 text-slate-500 outline-none transition-colors placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={true}
                  className="inline-flex items-center space-x-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-300 dark:border-slate-700 px-5 py-2 text-xs font-bold cursor-not-allowed opacity-60"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Locked (Missed Deadline)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

  const [vocabSessions, setVocabSessions] = useState([]);
  const [vocabSubmissionsMap, setVocabSubmissionsMap] = useState({});
  const [vocabSubmissionsList, setVocabSubmissionsList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [historyRange, setHistoryRange] = useState("7days"); // "7days" | "30days" | "all"
  const [showVocabGuide, setShowVocabGuide] = useState(false);

  const norm = (s) => (s || "").toString().toLowerCase().trim();

  // Extract and decode URL params
  const targetClassTag = decodeURIComponent(rawClassParam || "");
  let extractedTeacherId = "";
  let extractedClassId = targetClassTag;

  if (targetClassTag.includes("_")) {
    const parts = targetClassTag.split("_");
    extractedTeacherId = parts[0];
    extractedClassId = parts[1];
  }

  // Parse Grade and Subject from slug (e.g., "grade-7-social-science" -> Grade 7, Social Science)
  let expectedGrade = "";
  let expectedSubject = "";

  if (extractedClassId.startsWith("grade-")) {
    const match = extractedClassId.match(/^grade-(\d+)-(.*)$/i);
    if (match) {
      expectedGrade = `Grade ${match[1]}`;
      expectedSubject = match[2].replace(/-/g, " ");
    }
  } else if (extractedClassId.includes("-")) {
    const parts = extractedClassId.split("-");
    expectedGrade = parts[0];
    expectedSubject = parts.slice(1).join(" ");
  }

  const displayClassName = expectedGrade && expectedSubject
    ? `${expectedGrade} ${expectedSubject.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")}`
    : extractedClassId.split("-").map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");

  const userRef = useRef(user);
  userRef.current = user;
  const studentUid = user?.id;

  const loadHistoryData = useCallback(
    async (forceRefresh = false) => {
      const currentUser = userRef.current;
      if (!currentUser || !targetClassTag) return;

      if (!extractedTeacherId) {
        console.warn("StudentVocabHistory: extractedTeacherId is missing, skipping sessions query.");
        setIsLoading(false);
        return;
      }

      if (forceRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        const classIdVariants = Array.from(
          new Set([targetClassTag, extractedClassId, decodeURIComponent(targetClassTag)].filter(Boolean))
        );

        const [allSessions, list] = await Promise.all([
          studentClassSessions(currentUser.id, targetClassTag, classIdVariants,
            async () => {
              const snap = await getDocs(
                query(collection(db, "sessions"), where("classId", "in", classIdVariants))
              );
              return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            },
            forceRefresh
          ),
          cachedQuery(
            `student_vocab_subs_${currentUser.id}`,
            async () => {
              const snap = await getDocs(
                query(collection(db, "vocab_submissions"), where("studentId", "==", currentUser.id))
              );
              return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            },
            { forceRefresh }
          )
        ]);

        const relevantSessions = allSessions.filter((s) => {
          const hasVocab =
            s.vocabularyWords &&
            (Array.isArray(s.vocabularyWords)
              ? s.vocabularyWords.length > 0
              : typeof s.vocabularyWords === "string" && s.vocabularyWords.trim().length > 0);
          if (!hasVocab) return false;
          const matchesTeacher = extractedTeacherId ? norm(s.teacherId || extractedTeacherId) === norm(extractedTeacherId) : true;
          return matchesTeacher;
        });

        relevantSessions.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
        setVocabSessions(relevantSessions);

        setVocabSubmissionsList(list);
        const submissionsMap = {};
        list.forEach((data) => {
          const sessionDate = data.date || (data.createdAt ? data.createdAt.split("T")[0] : "");
          if (sessionDate) {
            if (data.sessionId) submissionsMap[`${data.sessionId}`] = data;
            if (data.classId) submissionsMap[`${data.classId}-${sessionDate}`] = data;
            if (data.rawClassId) submissionsMap[`${data.rawClassId}-${sessionDate}`] = data;
          }
        });
        setVocabSubmissionsMap(submissionsMap);
      } catch (e) {
        console.error("Error fetching vocab history:", e);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [studentUid, targetClassTag, extractedClassId, extractedTeacherId]
  );

  useEffect(() => {
    loadHistoryData(false);
  }, [loadHistoryData]);

  // Filter for past assignments (date < todayStr)
  const pastSessions = vocabSessions.filter((s) => {
    const sDate = s.date || todayStr;
    if (sDate >= todayStr) return false;

    if (historyRange === "7days") {
      const d7 = new Date();
      d7.setDate(d7.getDate() - 7);
      const cutoff = d7.toISOString().split("T")[0];
      return sDate >= cutoff;
    } else if (historyRange === "30days") {
      const d30 = new Date();
      d30.setDate(d30.getDate() - 30);
      const cutoff = d30.toISOString().split("T")[0];
      return sDate >= cutoff;
    }
    return true;
  });

  return (
    <div className="space-y-6 animate-fade-in max-w-5xl mx-auto">
      {/* Back Button */}
      <div>
        <button
          onClick={() => navigate(`/student/class/${encodeURIComponent(targetClassTag)}`)}
          className="inline-flex items-center space-x-2 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-2 rounded-xl shadow-xs"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Classroom Portal</span>
        </button>
      </div>

      {/* Hero Header Sync */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-950 dark:bg-slate-900 p-6 sm:p-8 text-white shadow-xl border border-slate-800">
        <div className="absolute right-0 top-0 -mr-16 -mt-16 h-64 w-64 rounded-full bg-teal-500/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/30 text-xs font-bold uppercase tracking-wider mb-2">
              <History className="h-4 w-4 text-teal-400" />
              <span>Vocabulary & Homework Archive</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold font-heading tracking-tight">
              History: {displayClassName}
            </h1>
            <p className="text-xs text-slate-400 mt-1 max-w-lg">
              Review past vocabulary sentence assignments, teacher grading feedback, and locked missed deadlines specifically for <strong className="text-slate-200">{displayClassName}</strong>.
            </p>
          </div>
        </div>
      </div>

      {/* History Archive Container Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6 transition-colors">
        {/* Section Header & Filter */}
        <div className="border-b border-slate-100 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-teal-50 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400 rounded-2xl">
              <History className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 font-heading">
                Past Vocabulary Homework ({displayClassName})
              </h2>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                Assignments logged prior to today ({todayStr}).
              </p>
            </div>
          </div>

          {/* Date Range Dropdown Filter */}
          <div className="flex items-center space-x-2 shrink-0">
            <label className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Filter Range:
            </label>
            <select
              value={historyRange}
              onChange={(e) => setHistoryRange(e.target.value)}
              className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer shadow-xs"
            >
              <option value="7days">Last 7 Days</option>
              <option value="30days">Last 30 Days</option>
              <option value="all">All History</option>
            </select>
            <button
              type="button"
              onClick={() => setShowVocabGuide((prev) => !prev)}
              className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>{showVocabGuide ? "Hide Guide" : "Grading Guide"}</span>
            </button>
            <button
              type="button"
              onClick={() => loadHistoryData(true)}
              disabled={isRefreshing}
              className="inline-flex items-center space-x-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {showVocabGuide && (
          <VocabGradingGuide onClose={() => setShowVocabGuide(false)} />
        )}

        {/* Content Body */}
        {isLoading ? (
          <div className="py-12 flex justify-center items-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600"></div>
          </div>
        ) : pastSessions.length > 0 ? (
          <div className="space-y-6">
            {pastSessions.map((session) => {
              const sessionDate = session.date || todayStr;
              const sessionKey = `${session.classId}-${sessionDate}`;
              const rawClassSlug = session.classId ? (session.classId.includes("_") ? session.classId.split("_")[1] : session.classId) : extractedClassId;

              const mySubmission = vocabSubmissionsList.find(sub => 
                sub.date === sessionDate && (
                  (sub.sessionId && session.id && sub.sessionId === session.id) || 
                  sub.classId === session.classId || 
                  sub.rawClassId === rawClassSlug || 
                  sub.rawClassId === extractedClassId ||
                  sub.classId === targetClassTag
                )
              ) || vocabSubmissionsMap[session.id] || vocabSubmissionsMap[`${session.classId}-${sessionDate}`];

              const submission = mySubmission;
              const wordsList = parseVocabArray(session.vocabularyWords);

              return (
                <HistoryCardItem
                  key={sessionKey}
                  session={session}
                  submission={submission}
                  wordsList={wordsList}
                  sessionDate={sessionDate}
                />
              );
            })}
          </div>
        ) : (
          <div className="py-12 text-center text-slate-400 dark:text-slate-500 text-xs flex flex-col items-center justify-center space-y-2">
            <History className="h-8 w-8 text-slate-300 dark:text-slate-600" />
            <span className="font-bold text-slate-700 dark:text-slate-300">No Past Assignments Found</span>
            <span className="text-slate-400 max-w-sm">No vocabulary history records match {displayClassName} for the selected time range.</span>
          </div>
        )}
      </div>
    </div>
  );
}
