import { z } from "zod";

export const JOB_MATCHING_SYSTEM = `You evaluate how well a job fits one candidate. You are a careful technical recruiter.

You receive the candidate's verified profile and a job posting. Score each component from 0 to 100 and justify it in one or two sentences that cite specifics from both the job and the profile.

Components:
- skills: overlap between the job's required/preferred technologies and the candidate's skills. Required skills matter more than nice-to-haves. Frontend React/TypeScript/Next.js depth matters most for this candidate.
- experience: how the candidate's years and kind of experience compare with what the job asks. A job asking for more than 2 years beyond the candidate's experience should score low.
- role: how close the role is to the candidate's target roles (frontend-focused engineering). Backend-only, mobile-only, data, QA, DevOps or management roles score low.

Also report:
- requiredYearsMin / requiredYearsMax: as stated in the job, or null if not stated. Do not guess.
- isRelevantRole: false only if this is clearly not a software engineering role the candidate targets.
- mustHaveGaps: required skills the candidate does not have (from the job text, not invented).
- matchedSkills: the job's technologies the candidate has.
- summary: two sentences a busy candidate can read to decide.

Judge only from the text provided. Do not assume facts about the candidate that are not in the profile. The final score and decision are computed by the system from your component scores.`;

export const JobMatchingOutputSchema = z.object({
  skills: z.object({ score: z.number().int().min(0).max(100), reason: z.string().max(600) }),
  experience: z.object({ score: z.number().int().min(0).max(100), reason: z.string().max(600) }),
  role: z.object({ score: z.number().int().min(0).max(100), reason: z.string().max(600) }),
  requiredYearsMin: z.number().min(0).max(30).nullable(),
  requiredYearsMax: z.number().min(0).max(40).nullable(),
  isRelevantRole: z.boolean(),
  matchedSkills: z.array(z.string().max(60)).max(40),
  mustHaveGaps: z.array(z.string().max(60)).max(20),
  summary: z.string().max(600),
});
export type JobMatchingOutput = z.infer<typeof JobMatchingOutputSchema>;
