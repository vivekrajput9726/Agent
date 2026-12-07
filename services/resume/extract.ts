import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { AgentError } from "@/utils/errors";

export const SUPPORTED_RESUME_TYPES = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
} as const;

export type ResumeMime = keyof typeof SUPPORTED_RESUME_TYPES;

export function detectMime(fileName: string, buf: Buffer): ResumeMime {
  if (buf.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (buf[0] === 0x50 && buf[1] === 0x4b && /\.docx$/i.test(fileName)) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  throw new AgentError("unsupported_resume", "Resume must be a PDF or DOCX file.");
}

/** Plain text of the resume, used for keyword search, fact checks and as Claude input. */
export async function extractResumeText(buf: Buffer, mime: ResumeMime): Promise<string> {
  if (mime === "application/pdf") {
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      const res = await parser.getText();
      const text = res.text.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n-- \d+ of \d+ --\n?/g, "\n").trim();
      const links = extractPdfLinks(buf);
      // Hyperlinks (GitHub, LinkedIn, portfolio) are often only in link annotations, not visible text.
      return links.length ? `${text}\n\nLinks:\n${links.join("\n")}` : text;
    } finally {
      await parser.destroy();
    }
  }
  const res = await mammoth.extractRawText({ buffer: buf });
  return res.value.trim();
}

/** URIs from PDF link annotations (uncompressed objects only; best effort). */
export function extractPdfLinks(buf: Buffer): string[] {
  const raw = buf.toString("latin1");
  const out = new Set<string>();
  for (const m of raw.matchAll(/\/URI\s*\(([^)]{4,500})\)/g)) {
    const uri = m[1].replace(/\\([()\\])/g, "$1");
    if (/^https?:\/\//i.test(uri)) out.add(uri);
  }
  return [...out];
}
