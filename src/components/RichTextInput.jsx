import React, { useMemo } from "react";
import ReactDOM from "react-dom";
import ReactQuill from "react-quill-new";
import "react-quill-new/dist/quill.snow.css";
import { isNeutralWebBgColor, isNeutralWebTextColor } from "../utils/richTextUtils";

// React 19 polyfill for react-quill-new (findDOMNode was removed in React 19)
if (typeof window !== "undefined" && !ReactDOM.findDOMNode) {
  ReactDOM.findDOMNode = (componentOrElement) => {
    if (!componentOrElement) return null;
    if (componentOrElement instanceof HTMLElement) return componentOrElement;
    if (componentOrElement.current instanceof HTMLElement) return componentOrElement.current;
    return null;
  };
}

const COMPACT_TOOLBAR = [
  ["bold", "italic", "underline"],
  [{ color: [] }, { background: [] }],
  [{ list: "bullet" }, { list: "ordered" }],
  ["clean"]
];

const QUIZ_FORMATS = ["bold", "italic", "underline", "strike", "script"];
const QUIZ_TOOLBAR = [["bold", "italic", "underline", "strike"], [{ script: "sub" }, { script: "super" }], ["clean"]];

const NOTEBOOK_TOOLBAR = [
  ["bold", "italic", "underline", "strike"],
  [{ color: [] }, { background: [] }],
  [{ list: "bullet" }, { list: "ordered" }],
  ["clean"]
];

/**
 * Reusable rich-text input backed by react-quill-new.
 * Supports "compact" (vocab / teacher feedback) and "notebook" (student diary).
 */
export default function RichTextInput({
  value = "",
  onChange,
  placeholder = "",
  variant = "compact",
  handwriting = false,
  minHeight = 96,
  disabled = false,
  className = ""
}) {
  const modules = useMemo(
    () => ({
      toolbar: variant === "quiz" ? QUIZ_TOOLBAR : variant === "notebook" ? NOTEBOOK_TOOLBAR : COMPACT_TOOLBAR,
      clipboard: {
        matchVisual: false,
        matchers: [
          [
            1, // Node.ELEMENT_NODE
            (_node, delta) => {
              if (delta && Array.isArray(delta.ops)) {
                delta.ops.forEach((op) => {
                  if (op?.attributes) {
                    if (
                      op.attributes.background &&
                      isNeutralWebBgColor(op.attributes.background)
                    ) {
                      delete op.attributes.background;
                    }
                    if (op.attributes.color && isNeutralWebTextColor(op.attributes.color)) {
                      delete op.attributes.color;
                    }
                  }
                });
              }
              return delta;
            }
          ]
        ]
      }
    }),
    [variant]
  );

  const wrapperClass =
    variant === "notebook" ? "notebook-quill-wrapper" : "compact-quill-wrapper";

  return (
    <div
      className={`${wrapperClass} ${handwriting ? "rt-handwriting" : ""} ${
        disabled ? "opacity-60 pointer-events-none" : ""
      } ${className}`}
      style={{ "--rt-min-height": `${minHeight}px` }}
    >
      <ReactQuill
        formats={variant === "quiz" ? QUIZ_FORMATS : undefined}
        theme="snow"
        value={value || ""}
        onChange={(html, _delta, source) => {
          // Loading another choice or distributing pasted rows must not write stale editor values back.
          if (variant === "quiz" && source !== "user") return;
          if (onChange) onChange(html);
        }}
        modules={modules}
        placeholder={placeholder}
        readOnly={disabled}
      />
    </div>
  );
}
