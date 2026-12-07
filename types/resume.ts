import { z } from "zod";

/**
 * Structured resume content. For the ORIGINAL resume this is an extraction: every string must appear
 * in (or be a direct, lossless reformatting of) the uploaded document. For a CUSTOMIZED resume it is
 * a selection/reordering/rephrasing of the original's facts, checked by `services/resume/factCheck.ts`.
 */
export const ResumeContentSchema = z.object({
  name: z.string().nullable(),
  headline: z.string().nullable(),
  contact: z.object({
    email: z.string().nullable(),
    phone: z.string().nullable(),
    location: z.string().nullable(),
    links: z.array(z.string()),
  }),
  summary: z.string().nullable(),
  skills: z.array(z.object({ category: z.string(), items: z.array(z.string()) })),
  experience: z.array(
    z.object({
      company: z.string(),
      title: z.string(),
      location: z.string().nullable(),
      startDate: z.string().nullable(),
      endDate: z.string().nullable(),
      bullets: z.array(z.string()),
    }),
  ),
  projects: z.array(z.object({ name: z.string(), description: z.string().nullable(), bullets: z.array(z.string()), technologies: z.array(z.string()) })),
  education: z.array(
    z.object({
      institution: z.string(),
      degree: z.string().nullable(),
      field: z.string().nullable(),
      startDate: z.string().nullable(),
      endDate: z.string().nullable(),
      grade: z.string().nullable(),
    }),
  ),
  certifications: z.array(z.string()),
  /** Anything else in the resume (awards, languages...) kept verbatim. */
  otherSections: z.array(z.object({ heading: z.string(), lines: z.array(z.string()) })),
});
export type ResumeContent = z.infer<typeof ResumeContentSchema>;
