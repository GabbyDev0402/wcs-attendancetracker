import { modeName,teamTable } from "./modes.js";
export async function reportWorkbook({ session, students, rounds }) {
  const { default: Excel } = await import("exceljs");
  const book = new Excel.Workbook();
  function sheet(name, headers, widths, rows) {
    const tab = book.addWorksheet(name, { views: [{ state: "frozen", ySplit: 3 }] });
    tab.columns = widths.map(width => ({ width }));
    tab.mergeCells(1, 1, 1, headers.length);
    tab.getCell("A1").value = modeName(session)+" · "+session.title + " · " + session.className;
    tab.getCell("A1").font = { bold: true, size: 14 };
    tab.mergeCells(2, 1, 2, headers.length);
    tab.getCell("A2").value = session.finishedAt.toDate().toLocaleString();
    const head = tab.addRow(headers);
    head.eachCell(cell => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF33448A" } };
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    });
    tab.addRows(rows);
    tab.eachRow(row => { row.alignment = { vertical: "middle", wrapText: true }; });
    tab.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: headers.length } };
  }
  sheet("Students", ["Rank", "Student", "Points", "Correct", "Eligible", "Answered", "Accuracy (%)", "Avg seconds"],
    [9, 35, 14, 12, 12, 12, 16, 17], students.map(r =>
      [r.rank, r.name, r.score, r.correctCount, r.attempts, r.responses, r.percent, r.seconds]));
  sheet("Questions", ["No.", "Prompt", "Correct", "Wrong", "Skipped", "Accuracy (%)", "Correct answers"],
    [8, 58, 12, 12, 12, 16, 44], rounds.map(r => [r.index + 1, r.prompt, r.correctCount, r.wrong,
      r.eligibleCount - r.answeredCount, r.percent, r.options.filter(o => o.correct).map(o => o.label).join(", ")]));
  sheet("Choices", ["Question", "Choice", "Answer", "Correct", "Selections"], [14, 10, 54, 12, 15],
    rounds.flatMap(r => r.options.map((o, i) => [r.index + 1, "ABCD"[i], o.label, o.correct, o.votes])));
  if(session.teamState)sheet("Teams",["Rank","Team","Points","Accuracy (%)","Top contributor","Members"],[10,20,12,18,30,70],
    teamTable(session).map(t=>{
      const names=t.members.map(m=>students.find(r=>r.studentId===m.studentId)?.name);
      return [t.rank,t.name,t.score,Math.round(t.accuracy*100),names[0],names.join(", ")];
    }));
  if(session.mode==="speed_race")sheet("Race",["Rank","Driver","Progress (%)"],[10,35,18],students.map(r=>[r.rank,r.name,Math.round(r.distance*100)]));
  return book.xlsx.writeBuffer();
}

export async function downloadReport(report) {
  const url = URL.createObjectURL(new Blob([await reportWorkbook(report)], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const a = document.createElement("a");
  a.download = "Game-report-" + report.session.finishedAt.toMillis() + ".xlsx";
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
