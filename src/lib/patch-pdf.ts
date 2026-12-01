import type { Camera } from "./cameras";

// Builds and downloads the patch sheet as a real PDF. The PDF library loads only when asked for.
export async function downloadPatchPdf(cameras: Camera[], title: string) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const width = doc.internal.pageSize.getWidth(), height = doc.internal.pageSize.getHeight();
  doc.setFont("helvetica", "bold").setFontSize(18).text("ptzIP · Camera Patch Sheet", 40, 46);
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(90);
  doc.text(`${title} · ${cameras.length} cameras · ${new Date().toLocaleString("en-GB")}`, 40, 64);
  autoTable(doc, {
    startY: 82,
    margin: { left: 40, right: 40, bottom: 46 },
    head: [["#", "Camera", "Type", "Brand / Model", "IP address", "MAC", "Input", "Notes", "Status"]],
    body: cameras.map((c, i) => [String(i + 1), c.name, c.type, `${c.brand} ${c.model}`, `${c.ip}:${c.port}`, c.mac, c.input ?? "", c.notes ?? "", c.status]),
    styles: { fontSize: 9, cellPadding: 5, lineColor: 200, lineWidth: 0.5, textColor: 20 },
    headStyles: { fillColor: [16, 19, 23], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [245, 246, 248] },
    columnStyles: { 0: { cellWidth: 24 }, 4: { font: "courier" }, 5: { font: "courier" }, 7: { cellWidth: 150 } },
    didDrawPage: () => {
      doc.setFontSize(8).setTextColor(120);
      doc.text("© 2026 FG · SCF Ltd · ptzIP", 40, height - 24);
      doc.text(`Page ${doc.getNumberOfPages()}`, width - 40, height - 24, { align: "right" });
    },
  });
  doc.save("ptzIP-camera-patch-sheet.pdf");
}
