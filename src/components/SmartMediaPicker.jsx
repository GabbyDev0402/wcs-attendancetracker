import React, { useState, useRef } from "react";
import {
  UploadCloud,
  Camera,
  ClipboardPaste,
  Search,
  Link2,
  Loader2,
  ImagePlus,
  Check,
  X
} from "lucide-react";
import { toast } from "../context/FeedbackContext";
import {
  extractFilesFromClipboardData,
  resolveWikimediaImport,
  extractImageUrlFromText
} from "../utils/imageSearchUtils";
import ImageSearchModal from "./ImageSearchModal";

/**
 * Unified compact icon-first upload picker with hover tooltips supporting:
 * - File upload
 * - Mobile camera capture (capture="environment")
 * - Drag & drop + Ctrl+V paste (plus 1-click Paste button)
 * - Free Wikimedia Commons Image Search popup
 * - Optional Teacher Paste Link (https://... image URL import)
 */
export default function SmartMediaPicker({
  variant = "dropzone",
  accept = "image/*",
  multiple = false,
  disabled = false,
  isBusy = false,
  countLabel = "",
  uploadLabel = "Upload",
  allowCamera = true,
  allowImageSearch = true,
  allowPasteUrl = false,
  showLabels = false,
  helperText = "",
  onFilesSelected,
  onImageUrlSelected
}) {
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const zoneRef = useRef(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isUrlInputOpen, setIsUrlInputOpen] = useState(false);
  const [urlInputValue, setUrlInputValue] = useState("");
  const [isImportingUrl, setIsImportingUrl] = useState(false);

  const isDisabled = disabled || isBusy || isImportingUrl;
  const uploadTooltip = `${uploadLabel || "Upload"}${countLabel ? ` (${countLabel})` : ""}`;

  const emitFiles = async (fileList) => {
    const arr = Array.from(fileList || []).filter(Boolean);
    if (arr.length === 0 || !onFilesSelected) return;
    await onFilesSelected(multiple ? arr : [arr[0]]);
  };

  const emitImageUrl = async (url, suggestedName = "") => {
    if (!url || !onImageUrlSelected) return;
    setIsImportingUrl(true);
    try {
      await onImageUrlSelected(url, suggestedName);
      setUrlInputValue("");
      setIsUrlInputOpen(false);
    } finally {
      setIsImportingUrl(false);
    }
  };

  const handlePasteEvent = async (e) => {
    if (isDisabled) return;

    const files = extractFilesFromClipboardData(e.clipboardData, {
      imagesOnly: accept === "image/*" || !multiple
    });
    if (files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      await emitFiles(files);
      return;
    }

    if (allowPasteUrl && onImageUrlSelected) {
      const text = e.clipboardData?.getData?.("text/plain") || "";
      const url = extractImageUrlFromText(text);
      if (url) {
        e.preventDefault();
        e.stopPropagation();
        try {
          await emitImageUrl(url);
        } catch (err) {
          toast.error(err?.message || "Could not import pasted image link.");
        }
      }
    }
  };

  const handleDropEvent = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isDisabled) return;

    const files = Array.from(e.dataTransfer?.files || []).filter(Boolean);
    if (files.length > 0) {
      await emitFiles(files);
      return;
    }

    if (allowPasteUrl && onImageUrlSelected) {
      const uriList =
        e.dataTransfer?.getData?.("text/uri-list") ||
        e.dataTransfer?.getData?.("text/plain") ||
        "";
      const firstLine = uriList.split(/\r?\n/).find((l) => l && !l.startsWith("#")) || "";
      const url = extractImageUrlFromText(firstLine);
      if (url) {
        try {
          await emitImageUrl(url);
        } catch (err) {
          toast.error(err?.message || "Could not import dropped image link.");
        }
      }
    }
  };

  const handleQuickPasteClick = async () => {
    if (isDisabled) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.read) {
      try {
        const clipItems = await navigator.clipboard.read();
        const foundFiles = [];
        for (const clipItem of clipItems) {
          const imgType = clipItem.types.find((t) => t.startsWith("image/"));
          if (imgType) {
            const blob = await clipItem.getType(imgType);
            const ext = imgType.includes("jpeg") ? "jpg" : imgType.includes("webp") ? "webp" : "png";
            foundFiles.push(
              new File([blob], `pasted-image-${Date.now()}.${ext}`, { type: imgType })
            );
          }
        }
        if (foundFiles.length > 0) {
          await emitFiles(foundFiles);
          return;
        }
      } catch {
        // Fallback cleanly to Ctrl+V prompt if browser clipboard permission was dismissed
      }
    }

    zoneRef.current?.focus();
    toast.info("Press Ctrl+V (or Cmd+V) to paste your copied image.");
  };

  const handleSubmitUrl = async () => {
    const clean = extractImageUrlFromText(urlInputValue);
    if (!clean) {
      toast.warning("Please enter a valid HTTPS image link.");
      return;
    }
    try {
      await emitImageUrl(clean);
    } catch (err) {
      toast.error(err?.message || "Could not import that image link.");
    }
  };

  const hiddenInputs = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        disabled={isDisabled}
        onChange={(e) => {
          emitFiles(e.target.files);
          e.target.value = "";
        }}
        className="hidden"
      />
      {allowCamera && (
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          disabled={isDisabled}
          onChange={(e) => {
            emitFiles(e.target.files);
            e.target.value = "";
          }}
          className="hidden"
        />
      )}
    </>
  );

  const searchModal = allowImageSearch && onImageUrlSelected && (
    <ImageSearchModal
      isOpen={isSearchOpen}
      onClose={() => setIsSearchOpen(false)}
      onSelectImage={async (item) => {
        const url = await resolveWikimediaImport(item);
        try {
          await emitImageUrl(url, item.suggestedName);
        } catch (error) {
          if (url === item.thumbUrl || !/could not download/i.test(error.message)) throw error;
          await emitImageUrl(item.thumbUrl, item.suggestedName);
        }
      }}
    />
  );

  const urlPopover = isUrlInputOpen && allowPasteUrl && (
    <div className="mt-2 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 shadow-sm">
      <input
        type="url"
        value={urlInputValue}
        onChange={(e) => setUrlInputValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            handleSubmitUrl();
          }
        }}
        placeholder="https://... image link"
        className="flex-1 min-w-[160px] text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
      />
      <button
        type="button"
        disabled={isImportingUrl || !urlInputValue.trim()}
        onClick={handleSubmitUrl}
        title="Add image from link"
        aria-label="Add image from link"
        className="inline-flex items-center justify-center h-7 w-7 rounded-lg bg-brand-600 hover:bg-brand-700 text-white cursor-pointer disabled:opacity-50 shrink-0"
      >
        {isImportingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
      </button>
      <button
        type="button"
        disabled={isImportingUrl}
        onClick={() => {
          setIsUrlInputOpen(false);
          setUrlInputValue("");
        }}
        title="Cancel"
        aria-label="Cancel link input"
        className="inline-flex items-center justify-center h-7 w-7 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  const renderIconActionRow = ({ sizeClass = "h-8 w-8", isDropzone = false } = {}) => {
    const UploadIcon = isDropzone ? UploadCloud : ImagePlus;
    const usePillLabels = Boolean(showLabels && isDropzone);
    return (
      <div className="inline-flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => fileInputRef.current?.click()}
          title={uploadTooltip}
          aria-label={uploadTooltip}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
            usePillLabels
              ? "h-8 px-2.5 text-xs font-semibold bg-brand-600 hover:bg-brand-700 border-brand-600 text-white shadow-2xs"
              : isDropzone
              ? "h-9 px-2.5 bg-brand-600 hover:bg-brand-700 border-brand-600 text-white shadow-2xs"
              : `${sizeClass} border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-brand-400 text-slate-600 dark:text-slate-300 hover:text-brand-600 dark:hover:text-brand-400`
          } ${countLabel && !isDropzone ? "w-auto px-2" : ""}`}
        >
          {isBusy || isImportingUrl ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
          ) : (
            <UploadIcon className="h-3.5 w-3.5 shrink-0" />
          )}
          {usePillLabels && <span>Upload</span>}
          {countLabel && !isDropzone && (
            <span className="text-[10.5px] font-bold leading-none">{countLabel}</span>
          )}
        </button>

        {allowCamera && (
          <button
            type="button"
            disabled={isDisabled}
            onClick={() => cameraInputRef.current?.click()}
            title="Take photo"
            aria-label="Take photo"
            className={`inline-flex items-center justify-center gap-1.5 ${
              usePillLabels
                ? "md:hidden h-8 px-2.5 text-xs font-semibold"
                : isDropzone
                ? "h-9 w-9"
                : sizeClass
            } rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-400 text-emerald-700 dark:text-emerald-400 transition-colors cursor-pointer disabled:opacity-50`}
          >
            <Camera className="h-3.5 w-3.5 shrink-0" />
            {usePillLabels && <span>Camera</span>}
          </button>
        )}

        {isDropzone && (
          <button
            type="button"
            disabled={isDisabled}
            onClick={handleQuickPasteClick}
            title="Paste image (Ctrl+V)"
            aria-label="Paste image (Ctrl+V)"
            className={`inline-flex items-center justify-center gap-1.5 ${
              usePillLabels ? "h-8 px-2.5 text-xs font-semibold" : "h-9 w-9"
            } rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-400 text-amber-700 dark:text-amber-400 transition-colors cursor-pointer disabled:opacity-50`}
          >
            <ClipboardPaste className="h-3.5 w-3.5 shrink-0" />
            {usePillLabels && <span>Paste</span>}
          </button>
        )}

        {allowImageSearch && onImageUrlSelected && (
          <button
            type="button"
            disabled={isDisabled}
            onClick={() => setIsSearchOpen(true)}
            title="Search free images"
            aria-label="Search free images"
            className={`inline-flex items-center justify-center gap-1.5 ${
              usePillLabels
                ? "h-8 px-2.5 text-xs font-semibold"
                : isDropzone
                ? "h-9 w-9"
                : sizeClass
            } rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-teal-400 text-teal-700 dark:text-teal-400 transition-colors cursor-pointer disabled:opacity-50`}
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            {usePillLabels && <span>Search</span>}
          </button>
        )}

        {allowPasteUrl && onImageUrlSelected && (
          <button
            type="button"
            disabled={isDisabled}
            onClick={() => setIsUrlInputOpen((prev) => !prev)}
            title="Paste image link"
            aria-label="Paste image link"
            className={`inline-flex items-center justify-center gap-1.5 ${
              usePillLabels
                ? "h-8 px-2.5 text-xs font-semibold"
                : isDropzone
                ? "h-9 w-9"
                : sizeClass
            } rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
              isUrlInputOpen
                ? "border-brand-500 bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300"
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 text-indigo-700 dark:text-indigo-400"
            }`}
          >
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            {usePillLabels && <span>Link</span>}
          </button>
        )}
      </div>
    );
  };

  if (variant === "mini") {
    return (
      <div
        ref={zoneRef}
        tabIndex={0}
        onPaste={handlePasteEvent}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDisabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDropEvent}
        className={`outline-none rounded-lg transition-colors ${
          isDragging ? "ring-2 ring-brand-500 bg-brand-50/40 dark:bg-brand-950/30" : ""
        }`}
      >
        {hiddenInputs}
        {renderIconActionRow({ sizeClass: "h-7 w-7", isDropzone: false })}
        {urlPopover}
        {searchModal}
      </div>
    );
  }

  if (variant === "compact") {
    return (
      <div
        ref={zoneRef}
        tabIndex={0}
        onPaste={handlePasteEvent}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDisabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDropEvent}
        className={`outline-none rounded-xl transition-all ${
          isDragging ? "ring-2 ring-brand-500 bg-brand-50/40 dark:bg-brand-950/30 p-0.5" : ""
        }`}
      >
        {hiddenInputs}
        {renderIconActionRow({ sizeClass: "h-8 w-8", isDropzone: false })}
        {urlPopover}
        {searchModal}
      </div>
    );
  }

  // Default: "dropzone"
  return (
    <div
      ref={zoneRef}
      tabIndex={0}
      onPaste={handlePasteEvent}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDisabled) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDropEvent}
      className={`rounded-2xl border-2 border-dashed px-4 py-3.5 transition-all outline-none focus:ring-2 focus:ring-brand-500/40 ${
        disabled
          ? "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 opacity-60"
          : isDragging
          ? "border-brand-500 bg-brand-50/70 dark:bg-brand-950/40 scale-[1.01]"
          : "border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hover:border-brand-400"
      }`}
    >
      {hiddenInputs}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="text-left">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
            {isImportingUrl
              ? "Adding image..."
              : isBusy
              ? "Uploading..."
              : uploadTooltip}
          </div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500">
            {helperText || "Drop files or press Ctrl+V"}
          </div>
        </div>

        {renderIconActionRow({ isDropzone: true })}
      </div>

      {urlPopover}
      {searchModal}
    </div>
  );
}
