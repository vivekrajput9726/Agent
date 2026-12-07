import { z } from "zod";

/* ----------------------------------------------------------------------------
 * Platforms
 * ------------------------------------------------------------------------- */

export const PLATFORMS = ["linkedin", "naukri", "indeed", "greenhouse", "lever", "ashby", "manual"] as const;
export type Platform = (typeof PLATFORMS)[number];

/**
 * How the system is allowed to interact with a platform.
 * - "api": a public, documented API that permits automated reads.
 * - "email_alerts": discovery only through job-alert emails the user subscribed to.
 * - "assisted": the user drives the browser; the agent reads/fills only pages the user opened.
 */
export type AccessMode = "api" | "email_alerts" | "assisted";

/** Whether the agent may click Submit itself, or must hand off to the user. */
export type SubmitMode = "auto_allowed" | "user_submits";

/* ----------------------------------------------------------------------------
 * Application lifecycle
 * ------------------------------------------------------------------------- */

export const APPLICATION_STATUSES = [
  "Discovered",
  "Analyzing",
  "Shortlisted",
  "Resume Prepared",
  "Ready to Apply",
  "Applying",
  "Applied",
  "Submission Unverified",
  "Action Required",
  "Rejected",
  "Interview Scheduled",
  "Offer Received",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const WORK_MODES = ["remote", "hybrid", "onsite", "unknown"] as const;
export type WorkMode = (typeof WORK_MODES)[number];

/* ----------------------------------------------------------------------------
 * Salary (normalised to INR lakhs per annum, "LPA")
 * ------------------------------------------------------------------------- */

export const SalarySchema = z.object({
  minLpa: z.number().nonnegative().nullable(),
  maxLpa: z.number().nonnegative().nullable(),
  currency: z.string().default("INR"),
  raw: z.string().nullable(),
  disclosed: z.boolean(),
});
export type Salary = z.infer<typeof SalarySchema>;

/* ----------------------------------------------------------------------------
 * Discovered job (what a discovery adapter produces)
 * ------------------------------------------------------------------------- */

export const DiscoveredJobSchema = z.object({
  platform: z.enum(PLATFORMS),
  externalJobId: z.string().nullable(),
  url: z.string().url(),
  applyUrl: z.string().url().nullable(),
  companyName: z.string().min(1),
  companyInfo: z.string().nullable(),
  title: z.string().min(1),
  description: z.string().nullable(),
  /** false when we only have a teaser (e.g. from an alert email) and need the full JD. */
  descriptionComplete: z.boolean(),
  location: z.string().nullable(),
  workMode: z.enum(WORK_MODES),
  salary: SalarySchema,
  requiredExperience: z
    .object({ minYears: z.number().nullable(), maxYears: z.number().nullable(), raw: z.string().nullable() })
    .nullable(),
  employmentType: z.string().nullable(),
  postedAt: z.string().nullable(),
  source: z.string(),
});
export type DiscoveredJob = z.infer<typeof DiscoveredJobSchema>;

/* ----------------------------------------------------------------------------
 * Stored application record (one per job posting)
 * ------------------------------------------------------------------------- */

export interface ApplicationRecord {
  id: number;
  candidateId: number;
  platform: Platform;
  externalJobId: string | null;
  jobUrl: string;
  applyUrl: string | null;
  canonicalUrl: string;
  dedupeKey: string;
  companyName: string;
  companyInfo: string | null;
  jobTitle: string;
  jobDescription: string | null;
  descriptionComplete: boolean;
  location: string | null;
  workMode: WorkMode;
  salary: Salary;
  requiredExperience: string | null;
  requiredExperienceMinYears: number | null;
  requiredExperienceMaxYears: number | null;
  employmentType: string | null;
  postedAt: string | null;
  matchScore: number | null;
  matchBand: MatchBand | null;
  matchDecision: MatchDecision | null;
  matchExplanation: string | null;
  resumeVersionId: number | null;
  customizedResumePath: string | null;
  status: ApplicationStatus;
  actionReason: string | null;
  applicationDate: string | null;
  submissionConfirmation: string | null;
  applicationReferenceId: string | null;
  verificationMethod: string | null;
  errorLog: string | null;
  discoveredAt: string;
  lastUpdated: string;
}

/* ----------------------------------------------------------------------------
 * Matching
 * ------------------------------------------------------------------------- */

export const MATCH_BANDS = ["Excellent", "Strong", "Good", "Moderate", "Low"] as const;
export type MatchBand = (typeof MATCH_BANDS)[number];

export const MATCH_DECISIONS = ["auto_apply", "shortlist", "reject", "low_priority", "needs_details"] as const;
export type MatchDecision = (typeof MATCH_DECISIONS)[number];

/* ----------------------------------------------------------------------------
 * Human actions (things the agent must hand back to the user)
 * ------------------------------------------------------------------------- */

export const HUMAN_ACTION_TYPES = [
  "captcha",
  "login_required",
  "mfa_required",
  "legal_declaration",
  "unknown_question",
  "uncertain_profile_data",
  "user_submit_required",
  "capture_job_details",
  "verification_failed",
  "automation_unsupported",
  "resume_missing",
] as const;
export type HumanActionType = (typeof HUMAN_ACTION_TYPES)[number];
