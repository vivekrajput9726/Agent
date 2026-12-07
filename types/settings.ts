import { z } from "zod";

export const PlatformSettingsSchema = z.object({
  enabled: z.boolean(),
  /**
   * Only meaningful for platforms whose terms allow automated submission (Greenhouse, Lever, Ashby
   * hosted forms). LinkedIn, Naukri and Indeed are always hand-off: the user clicks Submit.
   */
  autoSubmit: z.boolean().default(false),
  /** Minimum seconds between automated requests to this platform. */
  minRequestIntervalSec: z.number().int().min(1).max(3600).default(5),
});
export type PlatformSettings = z.infer<typeof PlatformSettingsSchema>;

export const AppSettingsSchema = z.object({
  platforms: z.object({
    linkedin: PlatformSettingsSchema,
    naukri: PlatformSettingsSchema,
    indeed: PlatformSettingsSchema,
    greenhouse: PlatformSettingsSchema,
    lever: PlatformSettingsSchema,
    ashby: PlatformSettingsSchema,
  }),

  /** Company job boards to poll through public ATS APIs. Board tokens/slugs, e.g. "acme". */
  atsBoards: z.object({
    greenhouse: z.array(z.string().regex(/^[a-z0-9_-]+$/i)).default([]),
    lever: z.array(z.string().regex(/^[a-z0-9_-]+$/i)).default([]),
    ashby: z.array(z.string().regex(/^[a-z0-9._-]+$/i)).default([]),
  }),

  schedule: z.object({
    timezone: z.string().default("Asia/Kolkata"),
    /** cron expressions; default 09:00, 14:00, 19:00 IST */
    discoveryCrons: z.array(z.string()).default(["0 9 * * *", "0 14 * * *", "0 19 * * *"]),
    dailySummaryCron: z.string().default("30 21 * * *"),
  }),

  matching: z.object({
    autoApplyMinScore: z.number().int().min(0).max(100).default(80),
    shortlistMinScore: z.number().int().min(0).max(100).default(70),
    /** Reject when the job's minimum required years exceed candidate years by more than this. */
    maxExperienceGapYears: z.number().min(0).max(20).default(2),
  }),

  applications: z.object({
    dailyLimit: z.number().int().min(0).max(200).default(15),
    /** Master switch. When false, nothing is ever submitted automatically. */
    autonomousSubmission: z.boolean().default(false),
    /** Keep the browser visible so the user can watch and step in. */
    headedBrowser: z.boolean().default(true),
  }),

  notifications: z.object({
    dashboard: z.boolean().default(true),
    email: z.boolean().default(false),
    emailTo: z.string().email().nullable().default(null),
  }),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const DEFAULT_SETTINGS: AppSettings = AppSettingsSchema.parse({
  platforms: {
    linkedin: { enabled: true, autoSubmit: false, minRequestIntervalSec: 20 },
    naukri: { enabled: true, autoSubmit: false, minRequestIntervalSec: 20 },
    indeed: { enabled: true, autoSubmit: false, minRequestIntervalSec: 20 },
    greenhouse: { enabled: true, autoSubmit: false, minRequestIntervalSec: 3 },
    lever: { enabled: true, autoSubmit: false, minRequestIntervalSec: 3 },
    ashby: { enabled: true, autoSubmit: false, minRequestIntervalSec: 3 },
  },
  atsBoards: {},
  schedule: {},
  matching: {},
  applications: {},
  notifications: {},
});
