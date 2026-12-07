import PDFDocument from "pdfkit";
import type { ResumeContent } from "@/types/resume";

/**
 * ATS-friendly PDF: single column, standard font (Helvetica), real text (no images), simple section
 * headings, plain bullets, no tables or text boxes, links written out in full.
 */
export function renderResumePdf(c: ResumeContent): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margins: { top: 42, bottom: 42, left: 48, right: 48 }, info: { Title: `${c.name ?? "Resume"} - Resume`, Author: c.name ?? "" } });
    const chunks: Buffer[] = [];
    doc.on("data", (d: Buffer) => chunks.push(d));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const heading = (t: string) => {
      doc.moveDown(0.6).font("Helvetica-Bold").fontSize(11.5).fillColor("#111").text(t.toUpperCase());
      const y = doc.y + 1;
      doc.moveTo(doc.page.margins.left, y).lineTo(doc.page.margins.left + width, y).lineWidth(0.6).strokeColor("#999").stroke();
      doc.moveDown(0.3);
    };
    const body = (t: string, opts: PDFKit.Mixins.TextOptions = {}) => doc.font("Helvetica").fontSize(10).fillColor("#222").text(t, { lineGap: 1.5, ...opts });
    const bullet = (t: string) => body(`•  ${t}`, { indent: 0, paragraphGap: 1.5 });

    if (c.name) doc.font("Helvetica-Bold").fontSize(18).fillColor("#000").text(c.name);
    if (c.headline) doc.font("Helvetica").fontSize(11).fillColor("#333").text(c.headline);
    const contactLine = [c.contact.location, c.contact.email, c.contact.phone].filter(Boolean).join("  |  ");
    if (contactLine) body(contactLine);
    if (c.contact.links.length) body(c.contact.links.map((l) => l.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")).join("  |  "));

    if (c.summary) { heading("Summary"); body(c.summary); }

    if (c.skills.length) {
      heading("Technical Skills");
      for (const g of c.skills) {
        doc.font("Helvetica-Bold").fontSize(10).fillColor("#222").text(`${g.category}: `, { continued: true, lineGap: 1.5 });
        doc.font("Helvetica").text(g.items.join(", "));
      }
    }

    if (c.experience.length) {
      heading("Experience");
      for (const e of c.experience) {
        doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#111").text(`${e.title} - ${e.company}`, { continued: false });
        const meta = [e.location, [e.startDate, e.endDate].filter(Boolean).join(" - ")].filter(Boolean).join("  |  ");
        if (meta) doc.font("Helvetica-Oblique").fontSize(9.5).fillColor("#444").text(meta);
        e.bullets.forEach(bullet);
        doc.moveDown(0.4);
      }
    }

    if (c.projects.length) {
      heading("Projects");
      for (const p of c.projects) {
        doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#111").text(p.name);
        if (p.description) body(p.description);
        p.bullets.forEach(bullet);
        if (p.technologies.length) body(`Technologies: ${p.technologies.join(", ")}`);
        doc.moveDown(0.4);
      }
    }

    if (c.education.length) {
      heading("Education");
      for (const e of c.education) {
        doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#111").text([e.degree, e.field].filter(Boolean).join(", ") || e.institution);
        body([e.degree ? e.institution : null, [e.startDate, e.endDate].filter(Boolean).join(" - "), e.grade].filter(Boolean).join("  |  "));
      }
    }

    if (c.certifications.length) { heading("Certifications"); c.certifications.forEach(bullet); }
    for (const s of c.otherSections) { heading(s.heading); s.lines.forEach(bullet); }

    doc.end();
  });
}
