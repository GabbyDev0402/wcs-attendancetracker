import React, { useState, useEffect } from "react";
import { formatStudentName, getStudentInitials, getStudentPhotoUrl } from "../utils/helpers";

/**
 * Renders a student's uploaded profile photo when available, falling back to initials.
 */
export default function StudentAvatar({
  student,
  className = "h-8 w-8",
  fallbackClassName = "bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs"
}) {
  const photoUrl = getStudentPhotoUrl(student);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  if (photoUrl && !imgError) {
    return (
      <img
        src={photoUrl}
        alt={formatStudentName(student)}
        loading="lazy"
        onError={() => setImgError(true)}
        className={`${className} rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800`}
      />
    );
  }

  return (
    <div
      className={`${className} rounded-full flex items-center justify-center font-bold uppercase shrink-0 ${fallbackClassName}`}
    >
      {getStudentInitials(student)}
    </div>
  );
}
