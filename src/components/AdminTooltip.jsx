import React from "react";

const ALIGN_CLASSES = {
  left: "left-0",
  center: "left-1/2 -translate-x-1/2",
  right: "right-0"
};

const POSITION_CLASSES = {
  top: "bottom-full mb-2",
  bottom: "top-full mt-2"
};

/**
 * Reusable crisp tooltip matching the top-bar Dark Mode tooltip styling.
 */
export default function AdminTooltip({
  label,
  children,
  align = "center",
  position = "top",
  className = ""
}) {
  if (!label) {
    return <>{children}</>;
  }

  const alignClass = ALIGN_CLASSES[align] || ALIGN_CLASSES.center;
  const posClass = POSITION_CLASSES[position] || POSITION_CLASSES.top;

  return (
    <div className={`relative inline-flex group/tip ${className}`}>
      {children}
      <span
        role="tooltip"
        className={`pointer-events-none opacity-0 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 transition-opacity duration-150 absolute ${posClass} ${alignClass} px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-medium border border-slate-700/80 shadow-lg whitespace-nowrap z-50`}
      >
        {label}
      </span>
    </div>
  );
}
