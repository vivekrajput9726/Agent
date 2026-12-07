import type { AccessMode, DiscoveredJob, Platform, SubmitMode } from "@/types/domain";
import type { MailMessage } from "@/integrations/email/types";

export interface SearchCriteria {
  keywords: string[];
  roles: string[];
  locations: string[];
  candidateYears: number | null;
  maxExperienceGapYears: number;
}

export interface PlatformInfo {
  platform: Platform;
  label: string;
  accessMode: AccessMode;
  submitMode: SubmitMode;
  /** Shown in the dashboard so the user knows what this integration can and cannot do. */
  notes: string;
}

/** Sources that can be polled through a public, documented API. */
export interface ApiDiscoverySource {
  info: PlatformInfo;
  /** `boards` are company board tokens configured in Settings. */
  discover(boards: string[], fetchImpl?: typeof fetch): Promise<{ jobs: DiscoveredJob[]; errors: string[] }>;
}

/** Sources discovered from job-alert emails the user subscribed to. */
export interface EmailAlertSource {
  info: PlatformInfo;
  senderDomains: string[];
  parse(message: MailMessage): DiscoveredJob[];
}
