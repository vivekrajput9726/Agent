import type {
  ApplicationRecord, ApplicationStatus, DiscoveredJob, HumanActionType, MatchBand, MatchDecision, Platform,
} from "@/types/domain";
import type { CandidateProfile } from "@/types/profile";
import type { AppSettings } from "@/types/settings";

/**
 * Repository interfaces. Agents and services depend on these, never on SQL, so a PostgreSQL
 * implementation can be dropped in by providing another `Repositories` object.
 */

export interface ProfileRepository {
  get(candidateId?: number): CandidateProfile;
  save(profile: CandidateProfile): CandidateProfile;
}

export interface SettingsRepository {
  get(): AppSettings;
  save(settings: AppSettings): AppSettings;
}

export interface ResumeVersion {
  id: number;
  candidateId: number;
  kind: "original" | "customized";
  parentId: number | null;
  applicationId: number | null;
  label: string;
  filePath: string;
  mimeType: string;
  sha256: string;
  extractedText: string | null;
  contentJson: string | null;
  keywords: string[];
  changeNotes: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface ResumeRepository {
  create(v: Omit<ResumeVersion, "id" | "createdAt">): ResumeVersion;
  get(id: number): ResumeVersion | null;
  getActiveOriginal(candidateId: number): ResumeVersion | null;
  setActiveOriginal(id: number): void;
  list(candidateId: number, kind?: ResumeVersion["kind"]): ResumeVersion[];
  listForApplication(applicationId: number): ResumeVersion[];
  updateParsed(id: number, fields: { extractedText?: string; contentJson?: string }): void;
}

export type InsertJobResult =
  | { inserted: true; id: number }
  | { inserted: false; id: number; reason: "external_id" | "url" | "company_title" };

export interface ApplicationFilter {
  statuses?: ApplicationStatus[];
  platform?: Platform;
  minScore?: number;
  search?: string;
  discoveredSince?: string;
  limit?: number;
  offset?: number;
  orderBy?: "discovered" | "score" | "updated";
}

export interface ApplicationRepository {
  insertDiscovered(candidateId: number, job: DiscoveredJob): InsertJobResult;
  findDuplicate(candidateId: number, job: Pick<DiscoveredJob, "platform" | "externalJobId" | "url" | "companyName" | "title">):
    | { id: number; reason: "external_id" | "url" | "company_title" }
    | null;
  get(id: number): ApplicationRecord | null;
  list(filter?: ApplicationFilter): ApplicationRecord[];
  count(filter?: ApplicationFilter): number;
  updateStatus(id: number, status: ApplicationStatus, extra?: { actionReason?: string | null; error?: string }): void;
  updateJobDetails(id: number, job: Partial<DiscoveredJob>): void;
  saveMatch(
    id: number,
    m: { score: number; band: MatchBand; decision: MatchDecision; explanation: string; breakdown: unknown; method: string; model: string | null },
  ): void;
  linkResume(id: number, resumeVersionId: number, filePath: string): void;
  markSubmitted(id: number, r: { confirmation: string | null; referenceId: string | null; method: string | null; verified: boolean }): void;
  appendError(id: number, message: string): void;
  countSubmittedSince(sinceIso: string): number;
  /** True if any application for this company+title was already submitted on any platform. */
  hasSubmittedSimilar(candidateId: number, companyName: string, title: string, excludeId: number): boolean;
}

export interface AttemptRepository {
  start(applicationId: number): number;
  finish(id: number, r: { outcome: string; submitClicked?: boolean; formSnapshot?: unknown; screenshotPath?: string | null; error?: string | null }): void;
  listForApplication(applicationId: number): Array<{
    id: number; startedAt: string; finishedAt: string | null; outcome: string | null; submitClicked: boolean; screenshotPath: string | null; error: string | null; formSnapshot: unknown;
  }>;
  hasSubmitClick(applicationId: number): boolean;
  screenshotPath(attemptId: number): string | null;
  recentFailures(limit?: number): Array<{ id: number; applicationId: number; startedAt: string; outcome: string | null; error: string | null }>;
}

export interface HumanAction {
  id: number;
  applicationId: number | null;
  type: HumanActionType;
  message: string;
  details: Record<string, unknown> | null;
  status: "open" | "resolved" | "dismissed";
  createdAt: string;
  resolvedAt: string | null;
}

export interface HumanActionRepository {
  open(a: { applicationId: number | null; type: HumanActionType; message: string; details?: Record<string, unknown> }): number;
  resolve(id: number, status?: "resolved" | "dismissed"): void;
  list(status?: HumanAction["status"]): HumanAction[];
  openForApplication(applicationId: number): HumanAction[];
}

export interface AgentRun {
  id: number; agent: string; trigger: string; status: "running" | "succeeded" | "failed";
  applicationId: number | null; summary: string | null; error: string | null; startedAt: string; finishedAt: string | null;
}

export interface AgentLogRepository {
  startRun(agent: string, trigger: string, applicationId?: number | null): number;
  finishRun(id: number, status: "succeeded" | "failed", summary?: string | null, error?: string | null): void;
  log(runId: number | null, agent: string, level: "debug" | "info" | "warn" | "error", message: string, data?: unknown): void;
  recentRuns(limit?: number): AgentRun[];
  runningRuns(): AgentRun[];
  recentLogs(limit?: number, agent?: string): Array<{ id: number; runId: number | null; agent: string; level: string; message: string; data: unknown; createdAt: string }>;
}

export interface AuditRepository {
  record(actor: string, action: string, target?: string | null, details?: unknown): void;
  recent(limit?: number): Array<{ id: number; actor: string; action: string; target: string | null; details: unknown; createdAt: string }>;
}

export interface NotificationRepository {
  create(kind: string, title: string, body: string): number;
  list(limit?: number, unreadOnly?: boolean): Array<{ id: number; kind: string; title: string; body: string; read: boolean; createdAt: string }>;
  markRead(id: number): void;
}

export type CommandType =
  | "run_discovery" | "run_matching" | "prepare_application" | "submit_application"
  | "verify_application" | "capture_job" | "open_login_session" | "daily_summary" | "check_email"
  | "parse_resume" | "clear_browser_session";

export interface Command { id: number; type: CommandType; payload: Record<string, unknown>; status: string; result: string | null; createdAt: string }

export interface CommandRepository {
  enqueue(type: CommandType, payload?: Record<string, unknown>): number;
  claimNext(): Command | null;
  finish(id: number, status: "done" | "failed", result?: string): void;
  recent(limit?: number): Command[];
}

export interface EmailRepository {
  isProcessed(messageId: string): boolean;
  markProcessed(messageId: string, platform: string): void;
}

export interface Repositories {
  profiles: ProfileRepository;
  settings: SettingsRepository;
  resumes: ResumeRepository;
  applications: ApplicationRepository;
  attempts: AttemptRepository;
  humanActions: HumanActionRepository;
  agentLogs: AgentLogRepository;
  audit: AuditRepository;
  notifications: NotificationRepository;
  commands: CommandRepository;
  emails: EmailRepository;
}
