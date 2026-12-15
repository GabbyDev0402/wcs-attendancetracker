import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { db } from "../firebase/config";
import { collection, getCountFromServer, query, where } from "firebase/firestore";
import { cachedQuery } from "../utils/firestoreCache";
import { useAuth } from "../context/AuthContext";
import { formatDisplayName } from "../utils/helpers";
import ActiveTermBadge from "./ActiveTermBadge";
import AdminTooltip from "./AdminTooltip";
import ProfileSettingsModal from "./ProfileSettingsModal";
import {
  ArrowLeft,
  LayoutDashboard,
  BookOpen,
  BarChart3,
  FileSpreadsheet,
  NotebookPen,
  Users,
  GraduationCap,
  ShieldAlert,
  HardDrive,
  LogOut,
  Sun,
  Moon,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Camera,
  Gamepad2,
  ArrowLeftRight
} from "lucide-react";

const BADGE_STYLE_MAP = {
  amber: "bg-amber-500 text-white",
  brand: "bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-300",
  blue: "bg-blue-600 text-white",
  neutral: "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
};

const teacherTools = [
  { path: "/teacher/exam-converter", label: "Exam Converter", Icon: ArrowLeftRight },
  { path: "/teacher/game-maker", label: "Game Maker", Icon: Gamepad2 },
];

export default function AppShell({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const savedCollapsedPrefRef = useRef(
    typeof window !== "undefined" && localStorage.getItem("wsi_sidebar_collapsed") === "true"
  );
  const [isCollapsed, setIsCollapsed] = useState(() => savedCollapsedPrefRef.current);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [classroomHeader, setClassroomHeader] = useState(null);
  const [pendingDiariesCount, setPendingDiariesCount] = useState(0);
  const [adminBadges, setAdminBadges] = useState({
    teachers: 0,
    students: 0,
    compliance: 0,
    academic: 0,
    lessonPlans: 0
  });

  const [theme, setTheme] = useState(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("theme");
      if (saved) return saved;
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return "light";
  });

  useEffect(() => {
    if (theme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    localStorage.setItem("theme", theme);
  }, [theme]);

  const pathname = location.pathname;
  const isClassroomRoute = user?.role === "teacher" && pathname.startsWith("/teacher/class/");

  useEffect(() => {
    if (isClassroomRoute) {
      setIsCollapsed(true);
    } else {
      setIsCollapsed(savedCollapsedPrefRef.current);
      setClassroomHeader(null);
    }
  }, [isClassroomRoute]);

  useEffect(() => {
    const handleClassroomHeader = (e) => {
      setClassroomHeader(e?.detail || null);
    };
    window.addEventListener("wsi:classroom-header", handleClassroomHeader);
    return () => window.removeEventListener("wsi:classroom-header", handleClassroomHeader);
  }, []);

  const handleToggleSidebarCollapsed = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      if (!isClassroomRoute) {
        savedCollapsedPrefRef.current = next;
        if (typeof window !== "undefined") {
          localStorage.setItem("wsi_sidebar_collapsed", String(next));
        }
      }
      return next;
    });
  };

  const toggleTheme = () => setTheme((prev) => (prev === "light" ? "dark" : "light"));

  const isMathTeacher =
    user?.role === "teacher" &&
    (user?.assignments || []).some((a) =>
      String(a?.subject || "").toLowerCase().includes("math")
    );
  const currentTeacherUid = user?.id || user?.uid || "";

  // Fetch pending diary count via cached aggregation instead of streaming all diary docs on every page
  useEffect(() => {
    if (!isMathTeacher || !currentTeacherUid) {
      setPendingDiariesCount(0);
      return;
    }

    let current = true;
    const qPending = query(
      collection(db, "diaries"),
      where("status", "==", "pending"),
      where("mathTeacherId", "==", currentTeacherUid)
    );

    cachedQuery(
      `teacher_pending_diary_count_${currentTeacherUid}`,
      async () => {
        const snap = await getCountFromServer(qPending);
        return snap.data().count;
      },
      { ttlMs: 2 * 60 * 1000 }
    )
      .then((count) => {
        if (current) setPendingDiariesCount(Number(count) || 0);
      })
      .catch((err) => console.warn("Diary count unavailable:", err?.code || err?.message));

    const handlePendingDiariesSync = (e) => {
      if (typeof e?.detail?.count === "number") {
        setPendingDiariesCount(e.detail.count);
      }
    };
    window.addEventListener("wsi:pending-diaries-count", handlePendingDiariesSync);

    return () => {
      current = false;
      window.removeEventListener("wsi:pending-diaries-count", handlePendingDiariesSync);
    };
  }, [isMathTeacher, currentTeacherUid]);

  // Listen for live Admin sidebar badge counts broadcast from AdminDashboard
  useEffect(() => {
    if (user?.role !== "admin") return;
    const handleBadges = (e) => {
      if (e?.detail && typeof e.detail === "object") {
        setAdminBadges((prev) => ({ ...prev, ...e.detail }));
      }
    };
    window.addEventListener("wsi:admin-sidebar-badges", handleBadges);
    return () => window.removeEventListener("wsi:admin-sidebar-badges", handleBadges);
  }, [user?.role]);

  // Close mobile drawer on route change
  useEffect(() => {
    setIsMobileOpen(false);
  }, [location.pathname, location.search]);

  const canEditProfile = user?.role === "teacher" || user?.role === "admin";
  const tabParam = searchParams.get("tab") || "";
  const adminTab = tabParam || "overview";

  const handleOpenStorageFromSidebar = () => {
    setIsMobileOpen(false);
    if (location.pathname !== "/admin") {
      navigate("/admin?openStorage=1");
    } else {
      window.dispatchEvent(new CustomEvent("wsi:open-storage-modal"));
    }
  };

  const handleNavbarTermClick =
    user?.role === "admin"
      ? () => {
          setIsMobileOpen(false);
          if (location.pathname !== "/admin") {
            navigate("/admin?editTerm=1");
          } else {
            window.dispatchEvent(new CustomEvent("wsi:open-term-calendar"));
          }
        }
      : null;

  const handleLogout = () => {
    setIsMobileOpen(false);
    logout();
    navigate("/login");
  };

  const navItems =
    user?.role === "teacher"
      ? [
          {
            key: "dashboard",
            name: "Dashboard",
            path: "/teacher",
            icon: LayoutDashboard,
            isActive: pathname === "/teacher" && tabParam !== "diaries"
          },
          {
            key: "lesson-reports",
            name: "Lesson Reports",
            path: "/teacher/lesson-reports",
            icon: BookOpen,
            isActive:
              pathname.startsWith("/teacher/lesson-report") ||
              pathname === "/teacher/lessons"
          },
          {
            key: "monthly-reports",
            name: "Monthly Reports",
            path: "/teacher/reports",
            icon: BarChart3,
            isActive: pathname.startsWith("/teacher/reports")
          },
          {
            key: "lesson-plans",
            name: "Lesson Plans",
            path: "/teacher/lesson-plans",
            icon: FileSpreadsheet,
            isActive: pathname.startsWith("/teacher/lesson-plans")
          },
          ...(isMathTeacher
            ? [
                {
                  key: "diary-review",
                  name: "Diary Review",
                  path: "/teacher?tab=diaries",
                  icon: NotebookPen,
                  badge: pendingDiariesCount,
                  badgeTone: "amber",
                  isActive: pathname === "/teacher" && tabParam === "diaries"
                }
              ]
            : [])
        ]
      : user?.role === "admin"
      ? [
          {
            key: "overview",
            name: "Overview",
            path: "/admin?tab=overview",
            icon: LayoutDashboard,
            isActive: pathname === "/admin" && adminTab === "overview"
          },
          {
            key: "teachers",
            name: "Teachers",
            path: "/admin?tab=teachers",
            icon: Users,
            badge: adminBadges.teachers,
            badgeTone: "neutral",
            isActive: pathname === "/admin" && adminTab === "teachers"
          },
          {
            key: "students",
            name: "Students",
            path: "/admin?tab=students",
            icon: GraduationCap,
            badge: adminBadges.students,
            badgeTone: "neutral",
            isActive: pathname === "/admin" && adminTab === "students"
          },
          {
            key: "compliance",
            name: "Compliance",
            path: "/admin?tab=compliance",
            icon: ShieldAlert,
            badge: adminBadges.compliance,
            badgeTone: "amber",
            isActive: pathname === "/admin" && adminTab === "compliance"
          },
          {
            key: "academic",
            name: "Exam Scores",
            path: "/admin?tab=academic",
            icon: BookOpen,
            badge: adminBadges.academic,
            badgeTone: "brand",
            isActive: pathname === "/admin" && adminTab === "academic"
          },
          {
            key: "lesson-plans",
            name: "Lesson Plans",
            path: "/admin?tab=lesson-plans",
            icon: FileSpreadsheet,
            badge: adminBadges.lessonPlans,
            badgeTone: "blue",
            isActive: pathname === "/admin" && adminTab === "lesson-plans"
          },
          {
            key: "attendance",
            name: "Attendance",
            path: "/admin?tab=attendance",
            icon: BarChart3,
            isActive: pathname === "/admin" && adminTab === "attendance"
          }
        ]
      : [];

  const getCurrentPageTitle = () => {
    const matched = navItems.find((item) => item.isActive);
    if (matched) return matched.name;
    const tool = teacherTools.find(({ path }) => pathname.startsWith(path));
    if (tool) return tool.label;
    if (pathname.startsWith("/teacher/class/")) return "Classroom";
    return user?.role === "admin" ? "Admin Console" : "Dashboard";
  };

  const formattedToday = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  });

  const displayName = formatDisplayName(user?.name) || (user?.role === "admin" ? "Admin" : "Teacher");

  const renderSidebarBody = (collapsedMode) => (
    <div className="flex flex-col h-full">
      {/* Top Brand Logo + Inline Online Status */}
      <div
        className={`h-14 flex items-center border-b border-slate-200 dark:border-slate-800/80 shrink-0 ${
          collapsedMode ? "justify-center px-2" : "justify-between px-4"
        }`}
      >
        <Link
          to={user?.role === "admin" ? "/admin" : "/teacher"}
          title={collapsedMode ? "WSI • Online" : "Washington School International (Online)"}
          className="flex items-center gap-2.5 group min-w-0"
        >
          <img
            src="/logo.png"
            alt="Washington School International Logo"
            className="h-9 w-9 object-contain rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white shadow-2xs group-hover:scale-105 transition-transform shrink-0"
          />
          {!collapsedMode && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-heading text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
                WSI
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span>Online</span>
              </span>
            </div>
          )}
        </Link>

        {/* Close drawer button inside mobile overlay */}
        {!collapsedMode && isMobileOpen && (
          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Main Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const badgeVal = Number(item.badge || 0);
          const badgeClass = BADGE_STYLE_MAP[item.badgeTone || "neutral"] || BADGE_STYLE_MAP.neutral;
          return (
            <Link
              key={item.key}
              to={item.path}
              title={item.name}
              className={`group relative flex items-center rounded-xl text-xs transition-all overflow-hidden ${
                collapsedMode
                  ? "justify-center px-2 py-2.5"
                  : "justify-between px-3 py-2.5"
              } ${
                item.isActive
                  ? "bg-brand-100/75 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 font-semibold shadow-2xs dark:shadow-none"
                  : "font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              {item.isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-brand-600 dark:bg-brand-400"
                />
              )}
              <div className={`flex items-center min-w-0 ${collapsedMode ? "" : "gap-3"}`}>
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    item.isActive
                      ? "text-brand-700 dark:text-brand-400"
                      : "text-slate-500 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300"
                  }`}
                />
                {!collapsedMode && <span className="truncate">{item.name}</span>}
              </div>

              {!collapsedMode && badgeVal > 0 && (
                <span
                  className={`ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none shrink-0 ${badgeClass}`}
                >
                  {badgeVal}
                </span>
              )}

              {collapsedMode && badgeVal > 0 && (
                <span
                  className={`absolute top-1.5 right-1.5 h-2 w-2 rounded-full ring-2 ring-white dark:ring-slate-950 ${
                    item.badgeTone === "amber"
                      ? "bg-amber-500"
                      : item.badgeTone === "blue"
                      ? "bg-blue-500"
                      : "bg-brand-500"
                  }`}
                />
              )}
            </Link>
          );
        })}

        {user?.role === "teacher" && (
          <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800/80">
            {!collapsedMode && (
              <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Tools
              </p>
            )}
            {teacherTools.map(({ path, label, Icon }) => {
              const active = pathname.startsWith(path);
              return collapsedMode ? (
                <AdminTooltip key={path} label={label} align="left" position="top" className="w-full">
                  <Link
                    key={path} to={path} aria-current={active ? "page" : undefined}
                    aria-label={label}
                    className={`relative w-full group flex items-center justify-center px-2 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                      active
                        ? "bg-brand-100/75 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 shadow-2xs dark:shadow-none"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-brand-600 dark:bg-brand-400"
                      />
                    )}
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        active
                          ? "text-brand-700 dark:text-brand-400"
                          : "text-slate-500 dark:text-slate-500 group-hover:text-brand-600 dark:group-hover:text-brand-400"
                      }`}
                    />
                  </Link>
                </AdminTooltip>
              ) : (
                <Link
                  key={path} to={path} aria-current={active ? "page" : undefined}
                  className={`relative w-full group flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all overflow-hidden ${
                    active
                      ? "bg-brand-100/75 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 shadow-2xs dark:shadow-none"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-brand-600 dark:bg-brand-400"
                    />
                  )}
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      active
                        ? "text-brand-700 dark:text-brand-400"
                        : "text-slate-500 dark:text-slate-500 group-hover:text-brand-600 dark:group-hover:text-brand-400"
                    }`}
                  />
                  <span className="truncate">{label}</span>
                </Link>
              );
            })}
          </div>
        )}

        {user?.role === "admin" && (
          <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800/80">
            {!collapsedMode && (
              <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                System
              </p>
            )}
            {collapsedMode ? (
              <AdminTooltip label="File Storage & Cleanup" align="left" position="top" className="w-full">
                <button
                  type="button"
                  onClick={handleOpenStorageFromSidebar}
                  aria-label="File Storage & Cleanup"
                  className="w-full group flex items-center justify-center px-2 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 transition-all cursor-pointer"
                >
                  <HardDrive className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-500 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors" />
                </button>
              </AdminTooltip>
            ) : (
              <button
                type="button"
                onClick={handleOpenStorageFromSidebar}
                className="w-full group flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 transition-all cursor-pointer text-left"
              >
                <HardDrive className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-500 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors" />
                <span className="truncate">File Storage &amp; Cleanup</span>
              </button>
            )}
          </div>
        )}
      </nav>

      {/* Bottom Pinned Profile Card + Sign Out */}
      <div className="border-t border-slate-200 dark:border-slate-800/80 p-2.5 shrink-0">
        <div
          className={`flex items-center ${
            collapsedMode ? "flex-col gap-2" : "justify-between gap-1.5"
          }`}
        >
          {canEditProfile ? (
            <button
              type="button"
              onClick={() => {
                setIsMobileOpen(false);
                setIsProfileModalOpen(true);
              }}
              title="Edit Profile & Photo"
              className={`group flex items-center rounded-xl p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer min-w-0 ${
                collapsedMode ? "justify-center" : "flex-1 gap-2.5 text-left"
              }`}
            >
              <div className="relative shrink-0">
                <img
                  src={user?.photoURL || user?.avatar}
                  alt={displayName}
                  className="h-9 w-9 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 object-cover"
                />
                <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-brand-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-xs">
                  <Camera className="h-2 w-2" />
                </span>
              </div>
              {!collapsedMode && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate group-hover:text-brand-700 dark:group-hover:text-brand-400 transition-colors">
                    {displayName}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 capitalize truncate">
                    {user?.role} • Edit Profile
                  </p>
                </div>
              )}
            </button>
          ) : (
            <div
              className={`flex items-center p-1.5 min-w-0 ${
                collapsedMode ? "justify-center" : "flex-1 gap-2.5 text-left"
              }`}
            >
              <img
                src={user?.photoURL || user?.avatar}
                alt={displayName}
                className="h-9 w-9 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 object-cover shrink-0"
              />
              {!collapsedMode && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {displayName}
                  </p>
                  <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 capitalize truncate">
                    {user?.role} Account
                  </p>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title="Sign Out"
            aria-label="Sign Out"
            className="p-2 rounded-xl text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 border border-transparent hover:border-rose-200/70 dark:hover:border-rose-900/50 transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200 print:block print:bg-white print:text-black">
      {/* Decorative background wash */}
      <div className="fixed top-0 left-0 -z-10 h-96 w-full bg-gradient-to-b from-brand-50/40 dark:from-brand-900/10 to-transparent pointer-events-none transition-colors duration-200 print:hidden" />

      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={`hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen shrink-0 border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-slate-950/95 transition-[width] duration-200 z-40 print:hidden ${
          isCollapsed ? "md:w-[72px]" : "md:w-60"
        }`}
      >
        {renderSidebarBody(isCollapsed)}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setIsMobileOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] h-full bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 shadow-2xl z-10">
            {renderSidebarBody(false)}
          </aside>
        </div>
      )}

      {/* Right Main Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen print:block print:min-h-0">
        {/* Slim Top Utility Bar */}
        <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-slate-950/85 backdrop-blur-md px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 transition-colors print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Desktop Collapse Toggle */}
            <button
              type="button"
              onClick={handleToggleSidebarCollapsed}
              title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              aria-label={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              className="hidden md:inline-flex p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              {isCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            {/* Mobile Drawer Toggle */}
            <button
              type="button"
              onClick={() => setIsMobileOpen(true)}
              aria-label="Open Sidebar"
              className="md:hidden inline-flex p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>

            {isClassroomRoute ? (
              <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <Link
                  to="/teacher"
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Dashboard</span>
                </Link>
                <span className="text-slate-300 dark:text-slate-600 text-xs select-none shrink-0">/</span>
                <span className="text-sm font-bold text-slate-900 dark:text-white font-heading truncate">
                  {classroomHeader?.className || "Classroom"}
                </span>
              </nav>
            ) : (
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100 font-heading truncate">
                {getCurrentPageTitle()}
              </span>
            )}

            <span
              className={`${
                isClassroomRoute ? "hidden lg:inline-block" : "hidden sm:inline-block"
              } h-3.5 w-px bg-slate-200 dark:bg-slate-700 shrink-0`}
            />

            <span
              className={`${
                isClassroomRoute ? "hidden lg:inline" : "hidden sm:inline"
              } text-xs font-medium text-slate-500 dark:text-slate-400 truncate`}
            >
              {formattedToday}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ActiveTermBadge variant="navbar" onClick={handleNavbarTermClick} />
            <div className="relative group">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"}
                className="p-1.5 rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </button>
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute right-0 top-full mt-2 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-medium border border-slate-700/80 shadow-lg whitespace-nowrap z-50">
                {theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"}
              </span>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main
          className={`flex-1 w-full mx-auto print:p-0 print:max-w-none print:w-full ${
            isClassroomRoute
              ? "max-w-[1440px] px-4 sm:px-6 py-4 sm:py-5"
              : "max-w-7xl px-4 sm:px-6 lg:px-8 py-6"
          }`}
        >
          {children}
        </main>

        {/* Minimalist Footer */}
        <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/40 py-5 text-center transition-colors duration-200 print:hidden">
          <p className="text-xs text-slate-500 dark:text-slate-500">
            &copy; {new Date().getFullYear()} Washington School International (Online). All rights reserved. Online Portal.
          </p>
        </footer>
      </div>

      {canEditProfile && (
        <ProfileSettingsModal
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
        />
      )}
    </div>
  );
}
