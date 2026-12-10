/**
 * Browser-side & Node-compatible Word (.docx) exam generator using the `docx` library.
 * Dynamically imports `docx` so Vite code-splits it out of the main bundle.
 */

import { richTextToPlainPreview } from "./richTextUtils.js";
import { calculateTaskQuizPoints, getGradedQuestions } from "./taskStudioUtils.js";

export function toCleanDocxText(raw = "") {
  const str = String(raw || "");
  if (!str) return "";
  if (/<[a-z][\s\S]*>/i.test(str)) {
    return richTextToPlainPreview(str, 0);
  }
  return str.replace(/\r\n?/g, "\n").trim();
}

function stripExistingLeadingNumber(text = "") {
  return String(text || "")
    .replace(/^(?:(?:Question|Problem|Item|Exercise|Q)\s*)?\d+\s*[.):\-–—]\s+/i, "")
    .trim();
}

function formatOptionLetter(index) {
  return String.fromCharCode(65 + (index % 26));
}

function buildMultilineParagraphs(docxApi, text, runOptions = {}, paragraphOptions = {}) {
  const { Paragraph, TextRun } = docxApi;
  const lines = String(text || "").split("\n");
  return lines.map(
    (line, idx) =>
      new Paragraph({
        ...paragraphOptions,
        spacing:
          idx < lines.length - 1
            ? { before: paragraphOptions?.spacing?.before || 0, after: 40 }
            : paragraphOptions?.spacing,
        children: [new TextRun({ text: line, font: "Arial", ...runOptions })]
      })
  );
}

/**
 * Pure builder returning a `docx.Document` instance.
 */
export function buildExamDocxDocument(docxApi, examData = {}, options = {}) {
  const {
    Document,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    AlignmentType,
    BorderStyle,
    ShadingType
  } = docxApi;

  const {
    variant = "student", // "student" | "teacher"
    includeSchoolHeader = true,
    schoolName = "Washington School International (Online)",
    includeStudentInfo = true,
    includeQuestionNumbers = true,
    includePointValues = true,
    includeSummaryKey = true,
    essayBlankLines = 5
  } = options;

  const isTeacher = variant === "teacher";
  const title = toCleanDocxText(examData?.title) || "Exported Exam";
  const description = toCleanDocxText(examData?.description);
  const questions = Array.isArray(examData?.questions) ? examData.questions : [];
  const totalPoints = calculateTaskQuizPoints(questions);
  const gradedList = getGradedQuestions(questions);

  const children = [];

  if (includeSchoolHeader && schoolName) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 60 },
        children: [
          new TextRun({
            text: schoolName.toUpperCase(),
            font: "Arial",
            size: 20,
            bold: true,
            color: "475569"
          })
        ]
      })
    );
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: description ? 80 : 120 },
      children: [
        new TextRun({
          text: isTeacher ? `${title} — ANSWER KEY` : title,
          font: "Arial",
          size: 32,
          bold: true,
          color: "0F172A"
        })
      ]
    })
  );

  if (description) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: description,
            font: "Arial",
            size: 20,
            italics: true,
            color: "475569"
          })
        ]
      })
    );
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: `Total Score: ${totalPoints} ${totalPoints === 1 ? "Point" : "Points"} · ${gradedList.length} ${gradedList.length === 1 ? "Question" : "Questions"}`,
          font: "Arial",
          size: 20,
          bold: true,
          color: "334155"
        })
      ]
    })
  );

  if (isTeacher) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        shading: { type: ShadingType.CLEAR, fill: "DCFCE7" },
        border: {
          top: { style: BorderStyle.SINGLE, size: 6, color: "16A34A" },
          bottom: { style: BorderStyle.SINGLE, size: 6, color: "16A34A" },
          left: { style: BorderStyle.SINGLE, size: 6, color: "16A34A" },
          right: { style: BorderStyle.SINGLE, size: 6, color: "16A34A" }
        },
        spacing: { before: 40, after: 220 },
        children: [
          new TextRun({
            text: "  TEACHER COPY — ANSWER KEY & SCORING GUIDE  ",
            font: "Arial",
            size: 20,
            bold: true,
            color: "166534"
          })
        ]
      })
    );
  } else if (includeStudentInfo) {
    children.push(
      new Paragraph({
        spacing: { before: 40, after: 240 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 8, color: "CBD5E1" }
        },
        children: [
          new TextRun({
            text: `Name: ______________________________    Date: ________________    Score: _____ / ${totalPoints}`,
            font: "Arial",
            size: 21,
            color: "1E293B"
          })
        ]
      })
    );
  }

  let qCounter = 0;
  const keySummaryRows = [];

  questions.forEach((q, idx) => {
    if (!q) return;

    if (q.type === "section") {
      const secTitle = toCleanDocxText(q.title) || `Section ${idx + 1}`;
      const secDesc = toCleanDocxText(q.description);
      children.push(
        new Paragraph({
          spacing: { before: 240, after: secDesc ? 60 : 140 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 8, color: "334155" }
          },
          children: [
            new TextRun({
              text: secTitle,
              font: "Arial",
              size: 24,
              bold: true,
              color: "0F172A"
            })
          ]
        })
      );
      if (secDesc) {
        children.push(
          ...buildMultilineParagraphs(
            docxApi,
            secDesc,
            { size: 20, italics: true, color: "475569" },
            { spacing: { after: 140 } }
          )
        );
      }
      return;
    }

    if (q.type === "info") {
      const infoTitle = toCleanDocxText(q.title);
      const infoBody = toCleanDocxText(q.content);
      const boxParas = [];
      if (infoTitle) {
        boxParas.push(
          new Paragraph({
            spacing: { after: infoBody ? 60 : 0 },
            children: [
              new TextRun({
                text: infoTitle,
                font: "Arial",
                size: 21,
                bold: true,
                color: "1E293B"
              })
            ]
          })
        );
      }
      if (infoBody) {
        boxParas.push(
          ...buildMultilineParagraphs(
            docxApi,
            infoBody,
            { size: 20, color: "334155" },
            { spacing: { after: 40 } }
          )
        );
      }
      if (boxParas.length > 0) {
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: "F1F5F9" },
                    margins: { top: 120, bottom: 120, left: 160, right: 160 },
                    borders: {
                      top: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                      bottom: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" },
                      left: { style: BorderStyle.SINGLE, size: 16, color: "64748B" },
                      right: { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1" }
                    },
                    children: boxParas
                  })
                ]
              })
            ]
          }),
          new Paragraph({ spacing: { after: 120 }, children: [] })
        );
      }
      return;
    }

    if (q.type === "image") {
      const caption = toCleanDocxText(q.caption) || q.imageName || "Reference Image / Diagram";
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 120 },
          children: [
            new TextRun({
              text: `[Figure: ${caption}${q.imageUrl ? ` (${q.imageUrl})` : ""}]`,
              font: "Arial",
              size: 19,
              italics: true,
              color: "475569"
            })
          ]
        })
      );
      return;
    }

    qCounter += 1;
    const pts = Math.max(0, Number(q.points) || 1);
    const rawPrompt = toCleanDocxText(q.prompt || q.text) || `Question ${qCounter}`;
    const cleanedPrompt = includeQuestionNumbers
      ? stripExistingLeadingNumber(rawPrompt) || rawPrompt
      : rawPrompt;
    const promptLines = cleanedPrompt.split("\n");
    const prefixText = includeQuestionNumbers ? `${qCounter}. ` : "";
    const ptsText = includePointValues ? ` (${pts} ${pts === 1 ? "pt" : "pts"})` : "";

    // Question Prompt Paragraph
    const firstLineRuns = [];
    if (prefixText) {
      firstLineRuns.push(
        new TextRun({ text: prefixText, font: "Arial", size: 21, bold: true, color: "0F172A" })
      );
    }
    firstLineRuns.push(
      new TextRun({ text: promptLines[0] || "", font: "Arial", size: 21, bold: true, color: "0F172A" })
    );
    if (ptsText && promptLines.length === 1) {
      firstLineRuns.push(
        new TextRun({ text: ptsText, font: "Arial", size: 19, color: "64748B" })
      );
    }
    children.push(
      new Paragraph({
        spacing: { before: 140, after: promptLines.length > 1 ? 40 : 80 },
        children: firstLineRuns
      })
    );

    if (promptLines.length > 1) {
      promptLines.slice(1).forEach((extraLine, eIdx) => {
        const isLastExtra = eIdx === promptLines.length - 2;
        const runs = [
          new TextRun({ text: extraLine, font: "Arial", size: 21, color: "1E293B" })
        ];
        if (isLastExtra && ptsText) {
          runs.push(
            new TextRun({ text: ptsText, font: "Arial", size: 19, color: "64748B" })
          );
        }
        children.push(
          new Paragraph({
            indent: { left: 260 },
            spacing: { after: isLastExtra ? 80 : 40 },
            children: runs
          })
        );
      });
    }

    if (q.type === "multipleChoice" || q.type === "checkboxes") {
      const options = Array.isArray(q.options) ? q.options : [];
      const correctIndices =
        q.type === "checkboxes"
          ? Array.isArray(q.correctOptionIndices)
            ? q.correctOptionIndices.map((n) => Number(n))
            : [Number(q.correctOptionIndex) || 0]
          : [Number(q.correctOptionIndex) || 0];
      const hasKey = !q.answerKeyMissing;
      const correctLabels = [];

      options.forEach((optText, oIdx) => {
        const letter = formatOptionLetter(oIdx);
        const isCorrect = hasKey && correctIndices.includes(oIdx);
        if (isCorrect) {
          correctLabels.push(`${letter}) ${String(optText || "").trim()}`);
        }
        const prefix =
          q.type === "checkboxes" && !isTeacher ? `[ ] ${letter}) ` : `${letter}) `;
        const highlightCorrect = isTeacher && isCorrect;

        children.push(
          new Paragraph({
            indent: { left: 420 },
            spacing: { after: 50 },
            children: [
              new TextRun({
                text: `${prefix}${String(optText || "")}`,
                font: "Arial",
                size: 20,
                bold: highlightCorrect,
                color: highlightCorrect ? "15803D" : "334155"
              }),
              ...(highlightCorrect
                ? [
                    new TextRun({
                      text: "   [CORRECT]",
                      font: "Arial",
                      size: 18,
                      bold: true,
                      color: "15803D"
                    })
                  ]
                : [])
            ]
          })
        );
      });

      keySummaryRows.push({
        num: String(qCounter),
        answer: hasKey && correctLabels.length > 0 ? correctLabels.join("; ") : "(No key set)",
        points: String(pts)
      });
    } else if (q.type === "identification") {
      const ans = toCleanDocxText(q.correctAnswer);
      if (isTeacher) {
        children.push(
          new Paragraph({
            indent: { left: 360 },
            spacing: { after: 70 },
            children: [
              new TextRun({
                text: "Answer: ",
                font: "Arial",
                size: 20,
                bold: true,
                color: "1E293B"
              }),
              new TextRun({
                text: ans || "(No key set)",
                font: "Arial",
                size: 20,
                bold: Boolean(ans),
                color: ans ? "15803D" : "94A3B8"
              })
            ]
          })
        );
      } else {
        children.push(
          new Paragraph({
            indent: { left: 360 },
            spacing: { after: 90 },
            children: [
              new TextRun({
                text: "Answer: __________________________________________________",
                font: "Arial",
                size: 20,
                color: "475569"
              })
            ]
          })
        );
      }

      keySummaryRows.push({
        num: String(qCounter),
        answer: ans || "(No key set)",
        points: String(pts)
      });
    } else if (q.type === "essay") {
      const rubric = toCleanDocxText(q.rubric || q.rationale);
      if (isTeacher) {
        children.push(
          new Paragraph({
            indent: { left: 360 },
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: rubric
                  ? `Grading Guide: ${rubric}`
                  : "Grading Guide: Open-ended response (teacher graded).",
                font: "Arial",
                size: 19,
                italics: true,
                color: "15803D"
              })
            ]
          })
        );
      } else {
        const linesCount = Math.max(2, Number(essayBlankLines) || 5);
        for (let b = 0; b < linesCount; b += 1) {
          children.push(
            new Paragraph({
              indent: { left: 360 },
              spacing: { before: 140, after: 40 },
              border: {
                bottom: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1" }
              },
              children: [new TextRun({ text: " ", font: "Arial", size: 20 })]
            })
          );
        }
      }

      keySummaryRows.push({
        num: String(qCounter),
        answer: rubric || "(Essay / Teacher Graded)",
        points: String(pts)
      });
    } else {
      keySummaryRows.push({
        num: String(qCounter),
        answer: "(Manual Grading)",
        points: String(pts)
      });
    }

    if (isTeacher && q.type !== "essay" && q.rationale) {
      const cleanRationale = toCleanDocxText(q.rationale);
      if (cleanRationale) {
        children.push(
          new Paragraph({
            indent: { left: 420 },
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: `Explanation: ${cleanRationale}`,
                font: "Arial",
                size: 18,
                italics: true,
                color: "475569"
              })
            ]
          })
        );
      }
    }
  });

  if (isTeacher && includeSummaryKey && keySummaryRows.length > 0) {
    children.push(
      new Paragraph({
        spacing: { before: 320, after: 120 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 8, color: "0F172A" }
        },
        children: [
          new TextRun({
            text: "ANSWER KEY SUMMARY",
            font: "Arial",
            size: 24,
            bold: true,
            color: "0F172A"
          })
        ]
      })
    );

    const headerRow = new TableRow({
      tableHeader: true,
      children: [
        { label: "#", width: 12 },
        { label: "Correct Answer / Rubric", width: 73 },
        { label: "Pts", width: 15 }
      ].map(
        (col) =>
          new TableCell({
            width: { size: col.width, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: "E2E8F0" },
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: col.label,
                    font: "Arial",
                    size: 19,
                    bold: true,
                    color: "0F172A"
                  })
                ]
              })
            ]
          })
      )
    });

    const dataRows = keySummaryRows.map(
      (row) =>
        new TableRow({
          children: [row.num, row.answer, row.points].map(
            (val, cIdx) =>
              new TableCell({
                width: {
                  size: cIdx === 0 ? 12 : cIdx === 1 ? 73 : 15,
                  type: WidthType.PERCENTAGE
                },
                margins: { top: 60, bottom: 60, left: 100, right: 100 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: val,
                        font: "Arial",
                        size: 19,
                        color: "1E293B"
                      })
                    ]
                  })
                ]
              })
          )
        })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headerRow, ...dataRows]
      })
    );
  }

  return new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1080,
              right: 1080,
              bottom: 1080,
              left: 1080
            }
          }
        },
        children
      }
    ]
  });
}

export async function generateExamDocxBlob(examData = {}, options = {}) {
  const docxApi = await import("docx");
  const doc = buildExamDocxDocument(docxApi, examData, options);
  return docxApi.Packer.toBlob(doc);
}

export async function generateExamDocxBuffer(examData = {}, options = {}) {
  const docxApi = await import("docx");
  const doc = buildExamDocxDocument(docxApi, examData, options);
  return docxApi.Packer.toBuffer(doc);
}

export async function downloadExamDocx(examData = {}, options = {}) {
  const blob = await generateExamDocxBlob(examData, options);
  const safeTitle = String(examData?.title || "wsi_exam")
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  const suffix = options?.variant === "teacher" ? "answer_key" : "student_copy";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeTitle || "wsi_exam"}_${suffix}.docx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
