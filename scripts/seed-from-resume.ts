/**
 * Import the original resume and build the profile proposal.
 *
 *   npm run cli -- seed-resume <resume.pdf> [structured.json]
 *
 * With Claude enabled, the resume is structured by Claude and grounded against the text.
 * Without it, a hand-made structured JSON can be supplied; it is grounded the same way and
 * rejected if anything in it is not in the resume.
 */
import fs from "node:fs";
import path from "node:path";
import { getEnv } from "@/config/env";
import { getRepositories } from "@/database";
import { getLLM } from "@/integrations/claude/client";
import { FileStore } from "@/services/files";
import { checkExtractionAgainstText } from "@/services/resume/factCheck";
import { proposeProfileFromResume, ResumeService } from "@/services/resume/resumeService";
import { ResumeContentSchema } from "@/types/resume";

export async function seedFromResume(resumePath: string, structuredPath?: string) {
  const env = getEnv();
  const repos = getRepositories();
  const svc = new ResumeService(repos, new FileStore(env.dataDir));
  const up = await svc.uploadOriginal(1, path.basename(resumePath), fs.readFileSync(resumePath));
  console.log(`Stored original resume as version ${up.versionId} (${up.textLength} chars of text).`);

  let content;
  if (structuredPath) {
    content = ResumeContentSchema.parse(JSON.parse(fs.readFileSync(structuredPath, "utf8")));
    const text = repos.resumes.get(up.versionId)!.extractedText!;
    const issues = checkExtractionAgainstText(content, text);
    if (issues.length) {
      console.error("Structured JSON is not grounded in the resume:", issues);
      process.exit(1);
    }
    repos.resumes.updateParsed(up.versionId, { contentJson: JSON.stringify(content) });
  } else {
    const res = await svc.structureOriginal(up.versionId, getLLM());
    content = res.content;
    if (res.issues.length) console.warn("Dropped ungrounded items:", res.issues);
  }

  const proposal = proposeProfileFromResume(repos.profiles.get(1), content);
  repos.profiles.save(proposal); // saved unconfirmed; the dashboard asks the candidate to review
  console.log(`Profile proposal saved for review: ${proposal.experience.length} roles, ${proposal.education.length} degrees, ${proposal.skills.technical.length} skills.`);
}
