import type { DB } from "../db";
import { nowIso } from "../db";
import type {
  AgentLogRepository, ApplicationFilter, ApplicationRepository, AttemptRepository, AuditRepository, Command,
  CommandRepository, EmailRepository, HumanAction, HumanActionRepository, NotificationRepository, ProfileRepository,
  Repositories, ResumeRepository, ResumeVersion, SettingsRepository,
} from "./types";
import type { ApplicationRecord, ApplicationStatus, DiscoveredJob, Salary } from "@/types/domain";
import { CandidateProfileSchema, SEED_PROFILE, type CandidateProfile } from "@/types/profile";
import { AppSettingsSchema, DEFAULT_SETTINGS, type AppSettings } from "@/types/settings";
import { canonicalizeUrl, normalizeText } from "@/utils/text";

type Row = Record<string, unknown>;
const json = (v: unknown) => (v === undefined ? null : JSON.stringify(v));
const parse = <T>(v: unknown, fallback: T): T => {
  if (typeof v !== "string") return fallback;
  try { return JSON.parse(v) as T; } catch { return fallback; }
};

export function dedupeKey(platform: string, company: string, title: string): string {
  return `${platform}|${normalizeText(company)}|${normalizeText(title)}`;
}

/* ------------------------------------------------------------------ profiles */
class SqliteProfileRepository implements ProfileRepository {
  constructor(private db: DB) {}
  get(candidateId = 1): CandidateProfile {
    const row = this.db.prepare("SELECT data FROM candidate_profiles WHERE id = ?").get(candidateId) as Row | undefined;
    if (!row) return this.save({ ...SEED_PROFILE, id: candidateId });
    return CandidateProfileSchema.parse(JSON.parse(row.data as string));
  }
  save(profile: CandidateProfile): CandidateProfile {
    const valid = CandidateProfileSchema.parse(profile);
    this.db.prepare(
      "INSERT INTO candidate_profiles (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
    ).run(valid.id, JSON.stringify(valid), nowIso());
    return valid;
  }
}

/* ------------------------------------------------------------------ settings */
class SqliteSettingsRepository implements SettingsRepository {
  constructor(private db: DB) {}
  get(): AppSettings {
    const row = this.db.prepare("SELECT data FROM settings WHERE id = 1").get() as Row | undefined;
    if (!row) return this.save(DEFAULT_SETTINGS);
    // Merge over defaults so new settings keys get sensible values after upgrades.
    const stored = JSON.parse(row.data as string);
    return AppSettingsSchema.parse({ ...DEFAULT_SETTINGS, ...stored, platforms: { ...DEFAULT_SETTINGS.platforms, ...stored.platforms } });
  }
  save(settings: AppSettings): AppSettings {
    const valid = AppSettingsSchema.parse(settings);
    this.db.prepare(
      "INSERT INTO settings (id, data, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
    ).run(JSON.stringify(valid), nowIso());
    return valid;
  }
}

/* ------------------------------------------------------------------ resumes */
function toResume(r: Row): ResumeVersion {
  return {
    id: r.id as number, candidateId: r.candidate_id as number, kind: r.kind as ResumeVersion["kind"],
    parentId: (r.parent_id as number) ?? null, applicationId: (r.application_id as number) ?? null,
    label: r.label as string, filePath: r.file_path as string, mimeType: r.mime_type as string, sha256: r.sha256 as string,
    extractedText: (r.extracted_text as string) ?? null, contentJson: (r.content_json as string) ?? null,
    keywords: parse<string[]>(r.keywords_json, []), changeNotes: (r.change_notes as string) ?? null,
    isActive: !!r.is_active, createdAt: r.created_at as string,
  };
}
class SqliteResumeRepository implements ResumeRepository {
  constructor(private db: DB) {}
  create(v: Omit<ResumeVersion, "id" | "createdAt">): ResumeVersion {
    const info = this.db.prepare(`INSERT INTO resume_versions
      (candidate_id, kind, parent_id, application_id, label, file_path, mime_type, sha256, extracted_text, content_json, keywords_json, change_notes, is_active, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      v.candidateId, v.kind, v.parentId, v.applicationId, v.label, v.filePath, v.mimeType, v.sha256, v.extractedText,
      v.contentJson, json(v.keywords), v.changeNotes, v.isActive ? 1 : 0, nowIso(),
    );
    return this.get(Number(info.lastInsertRowid))!;
  }
  get(id: number) {
    const r = this.db.prepare("SELECT * FROM resume_versions WHERE id = ?").get(id) as Row | undefined;
    return r ? toResume(r) : null;
  }
  getActiveOriginal(candidateId: number) {
    const r = this.db.prepare("SELECT * FROM resume_versions WHERE candidate_id = ? AND kind = 'original' AND is_active = 1 ORDER BY id DESC LIMIT 1").get(candidateId) as Row | undefined;
    return r ? toResume(r) : null;
  }
  setActiveOriginal(id: number) {
    const v = this.get(id);
    if (!v || v.kind !== "original") throw new Error("Only original resumes can be made active");
    this.db.transaction(() => {
      this.db.prepare("UPDATE resume_versions SET is_active = 0 WHERE candidate_id = ? AND kind = 'original'").run(v.candidateId);
      this.db.prepare("UPDATE resume_versions SET is_active = 1 WHERE id = ?").run(id);
    })();
  }
  list(candidateId: number, kind?: ResumeVersion["kind"]) {
    const rows = kind
      ? this.db.prepare("SELECT * FROM resume_versions WHERE candidate_id = ? AND kind = ? ORDER BY id DESC").all(candidateId, kind)
      : this.db.prepare("SELECT * FROM resume_versions WHERE candidate_id = ? ORDER BY id DESC").all(candidateId);
    return (rows as Row[]).map(toResume);
  }
  listForApplication(applicationId: number) {
    return (this.db.prepare("SELECT * FROM resume_versions WHERE application_id = ? ORDER BY id DESC").all(applicationId) as Row[]).map(toResume);
  }
  updateParsed(id: number, f: { extractedText?: string; contentJson?: string }) {
    if (f.extractedText !== undefined) this.db.prepare("UPDATE resume_versions SET extracted_text = ? WHERE id = ?").run(f.extractedText, id);
    if (f.contentJson !== undefined) this.db.prepare("UPDATE resume_versions SET content_json = ? WHERE id = ?").run(f.contentJson, id);
  }
}

/* ------------------------------------------------------------------ applications */
function toApp(r: Row): ApplicationRecord {
  return {
    id: r.id as number, candidateId: r.candidate_id as number, platform: r.platform as ApplicationRecord["platform"],
    externalJobId: (r.external_job_id as string) ?? null, jobUrl: r.job_url as string, applyUrl: (r.apply_url as string) ?? null,
    canonicalUrl: r.canonical_url as string, dedupeKey: r.dedupe_key as string, companyName: r.company_name as string,
    companyInfo: (r.company_info as string) ?? null, jobTitle: r.job_title as string, jobDescription: (r.job_description as string) ?? null,
    descriptionComplete: !!r.description_complete, location: (r.location as string) ?? null,
    workMode: r.work_mode as ApplicationRecord["workMode"], salary: parse<Salary>(r.salary_json, { minLpa: null, maxLpa: null, currency: "INR", raw: null, disclosed: false }),
    requiredExperience: (r.required_experience as string) ?? null,
    requiredExperienceMinYears: (r.required_experience_min_years as number) ?? null,
    requiredExperienceMaxYears: (r.required_experience_max_years as number) ?? null,
    employmentType: (r.employment_type as string) ?? null, postedAt: (r.posted_at as string) ?? null,
    matchScore: (r.match_score as number) ?? null, matchBand: (r.match_band as ApplicationRecord["matchBand"]) ?? null,
    matchDecision: (r.match_decision as ApplicationRecord["matchDecision"]) ?? null, matchExplanation: (r.match_explanation as string) ?? null,
    resumeVersionId: (r.resume_version_id as number) ?? null, customizedResumePath: (r.customized_resume_path as string) ?? null,
    status: r.status as ApplicationStatus, actionReason: (r.action_reason as string) ?? null,
    applicationDate: (r.application_date as string) ?? null, submissionConfirmation: (r.submission_confirmation as string) ?? null,
    applicationReferenceId: (r.application_reference_id as string) ?? null, verificationMethod: (r.verification_method as string) ?? null,
    errorLog: (r.error_log as string) ?? null, discoveredAt: r.discovered_at as string, lastUpdated: r.last_updated as string,
  };
}

function buildWhere(f: ApplicationFilter = {}): { sql: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (f.statuses?.length) { clauses.push(`status IN (${f.statuses.map(() => "?").join(",")})`); params.push(...f.statuses); }
  if (f.platform) { clauses.push("platform = ?"); params.push(f.platform); }
  if (f.minScore != null) { clauses.push("match_score >= ?"); params.push(f.minScore); }
  if (f.discoveredSince) { clauses.push("discovered_at >= ?"); params.push(f.discoveredSince); }
  if (f.search) {
    clauses.push("(company_name LIKE ? OR job_title LIKE ? OR location LIKE ?)");
    const s = `%${f.search}%`; params.push(s, s, s);
  }
  return { sql: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

const SUBMITTED_STATUSES: ApplicationStatus[] = ["Applied", "Submission Unverified", "Interview Scheduled", "Offer Received"];

class SqliteApplicationRepository implements ApplicationRepository {
  constructor(private db: DB) {}

  findDuplicate(candidateId: number, job: Pick<DiscoveredJob, "platform" | "externalJobId" | "url" | "companyName" | "title">) {
    if (job.externalJobId) {
      const r = this.db.prepare("SELECT id FROM applications WHERE candidate_id = ? AND platform = ? AND external_job_id = ?")
        .get(candidateId, job.platform, job.externalJobId) as Row | undefined;
      if (r) return { id: r.id as number, reason: "external_id" as const };
    }
    const r2 = this.db.prepare("SELECT id FROM applications WHERE candidate_id = ? AND canonical_url = ?").get(candidateId, canonicalizeUrl(job.url)) as Row | undefined;
    if (r2) return { id: r2.id as number, reason: "url" as const };
    // Same company + title on the same platform within 45 days is treated as the same posting (reposts).
    const since = new Date(Date.now() - 45 * 86400_000).toISOString();
    const r3 = this.db.prepare("SELECT id FROM applications WHERE candidate_id = ? AND dedupe_key = ? AND discovered_at >= ?")
      .get(candidateId, dedupeKey(job.platform, job.companyName, job.title), since) as Row | undefined;
    if (r3) return { id: r3.id as number, reason: "company_title" as const };
    return null;
  }

  insertDiscovered(candidateId: number, job: DiscoveredJob) {
    const dup = this.findDuplicate(candidateId, job);
    if (dup) return { inserted: false as const, ...dup };
    const now = nowIso();
    const info = this.db.prepare(`INSERT INTO applications
      (candidate_id, platform, external_job_id, job_url, apply_url, canonical_url, dedupe_key, company_name, company_info, job_title,
       job_description, description_complete, location, work_mode, salary_json, salary_min_lpa, salary_max_lpa, required_experience,
       required_experience_min_years, required_experience_max_years, employment_type, posted_at, source, status, discovered_at, last_updated)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Discovered',?,?)`).run(
      candidateId, job.platform, job.externalJobId, job.url, job.applyUrl, canonicalizeUrl(job.url),
      dedupeKey(job.platform, job.companyName, job.title), job.companyName, job.companyInfo, job.title, job.description,
      job.descriptionComplete ? 1 : 0, job.location, job.workMode, JSON.stringify(job.salary), job.salary.minLpa, job.salary.maxLpa,
      job.requiredExperience?.raw ?? null, job.requiredExperience?.minYears ?? null, job.requiredExperience?.maxYears ?? null,
      job.employmentType, job.postedAt, job.source, now, now,
    );
    return { inserted: true as const, id: Number(info.lastInsertRowid) };
  }

  get(id: number) {
    const r = this.db.prepare("SELECT * FROM applications WHERE id = ?").get(id) as Row | undefined;
    return r ? toApp(r) : null;
  }

  list(f: ApplicationFilter = {}) {
    const { sql, params } = buildWhere(f);
    const order = f.orderBy === "score" ? "match_score DESC NULLS LAST, discovered_at DESC"
      : f.orderBy === "updated" ? "last_updated DESC" : "discovered_at DESC";
    const rows = this.db.prepare(`SELECT * FROM applications ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...params, f.limit ?? 200, f.offset ?? 0) as Row[];
    return rows.map(toApp);
  }

  count(f: ApplicationFilter = {}) {
    const { sql, params } = buildWhere(f);
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM applications ${sql}`).get(...params) as { n: number }).n;
  }

  updateStatus(id: number, status: ApplicationStatus, extra: { actionReason?: string | null; error?: string } = {}) {
    this.db.prepare("UPDATE applications SET status = ?, action_reason = ?, last_updated = ? WHERE id = ?")
      .run(status, extra.actionReason ?? null, nowIso(), id);
    if (extra.error) this.appendError(id, extra.error);
  }

  updateJobDetails(id: number, job: Partial<DiscoveredJob>) {
    const sets: string[] = []; const params: unknown[] = [];
    const set = (col: string, v: unknown) => { sets.push(`${col} = ?`); params.push(v); };
    if (job.description !== undefined) set("job_description", job.description);
    if (job.descriptionComplete !== undefined) set("description_complete", job.descriptionComplete ? 1 : 0);
    if (job.companyInfo !== undefined) set("company_info", job.companyInfo);
    if (job.location !== undefined) set("location", job.location);
    if (job.workMode !== undefined) set("work_mode", job.workMode);
    if (job.applyUrl !== undefined) set("apply_url", job.applyUrl);
    if (job.employmentType !== undefined) set("employment_type", job.employmentType);
    if (job.salary) { set("salary_json", JSON.stringify(job.salary)); set("salary_min_lpa", job.salary.minLpa); set("salary_max_lpa", job.salary.maxLpa); }
    if (job.requiredExperience !== undefined) {
      set("required_experience", job.requiredExperience?.raw ?? null);
      set("required_experience_min_years", job.requiredExperience?.minYears ?? null);
      set("required_experience_max_years", job.requiredExperience?.maxYears ?? null);
    }
    if (!sets.length) return;
    set("last_updated", nowIso());
    this.db.prepare(`UPDATE applications SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
  }

  saveMatch(id: number, m: Parameters<ApplicationRepository["saveMatch"]>[1]) {
    const now = nowIso();
    this.db.transaction(() => {
      this.db.prepare("INSERT INTO match_evaluations (application_id, score, band, decision, breakdown_json, explanation, method, model, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(id, m.score, m.band, m.decision, JSON.stringify(m.breakdown), m.explanation, m.method, m.model, now);
      this.db.prepare("UPDATE applications SET match_score = ?, match_band = ?, match_decision = ?, match_explanation = ?, last_updated = ? WHERE id = ?")
        .run(m.score, m.band, m.decision, m.explanation, now, id);
    })();
  }

  linkResume(id: number, resumeVersionId: number, filePath: string) {
    this.db.prepare("UPDATE applications SET resume_version_id = ?, customized_resume_path = ?, last_updated = ? WHERE id = ?")
      .run(resumeVersionId, filePath, nowIso(), id);
  }

  markSubmitted(id: number, r: { confirmation: string | null; referenceId: string | null; method: string | null; verified: boolean }) {
    const now = nowIso();
    this.db.prepare(`UPDATE applications SET status = ?, application_date = COALESCE(application_date, ?), submission_confirmation = ?,
      application_reference_id = ?, verification_method = ?, action_reason = NULL, last_updated = ? WHERE id = ?`)
      .run(r.verified ? "Applied" : "Submission Unverified", now, r.confirmation, r.referenceId, r.method, now, id);
  }

  appendError(id: number, message: string) {
    const line = `[${nowIso()}] ${message}`;
    this.db.prepare("UPDATE applications SET error_log = CASE WHEN error_log IS NULL THEN ? ELSE error_log || char(10) || ? END, last_updated = ? WHERE id = ?")
      .run(line, line, nowIso(), id);
  }

  countSubmittedSince(sinceIso: string) {
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM applications WHERE application_date >= ? AND status IN (${SUBMITTED_STATUSES.map(() => "?").join(",")})`)
      .get(sinceIso, ...SUBMITTED_STATUSES) as { n: number }).n;
  }

  hasSubmittedSimilar(candidateId: number, companyName: string, title: string, excludeId: number) {
    const rows = this.db.prepare(`SELECT company_name, job_title FROM applications WHERE candidate_id = ? AND id != ? AND status IN (${SUBMITTED_STATUSES.map(() => "?").join(",")})`)
      .all(candidateId, excludeId, ...SUBMITTED_STATUSES) as Row[];
    const c = normalizeText(companyName); const t = normalizeText(title);
    return rows.some((r) => normalizeText(r.company_name as string) === c && normalizeText(r.job_title as string) === t);
  }
}

/* ------------------------------------------------------------------ attempts */
class SqliteAttemptRepository implements AttemptRepository {
  constructor(private db: DB) {}
  start(applicationId: number) {
    return Number(this.db.prepare("INSERT INTO application_attempts (application_id, started_at) VALUES (?, ?)").run(applicationId, nowIso()).lastInsertRowid);
  }
  finish(id: number, r: Parameters<AttemptRepository["finish"]>[1]) {
    this.db.prepare("UPDATE application_attempts SET finished_at = ?, outcome = ?, submit_clicked = MAX(submit_clicked, ?), form_snapshot_json = COALESCE(?, form_snapshot_json), screenshot_path = COALESCE(?, screenshot_path), error = ? WHERE id = ?")
      .run(nowIso(), r.outcome, r.submitClicked ? 1 : 0, json(r.formSnapshot), r.screenshotPath ?? null, r.error ?? null, id);
  }
  listForApplication(applicationId: number) {
    return (this.db.prepare("SELECT * FROM application_attempts WHERE application_id = ? ORDER BY id DESC").all(applicationId) as Row[]).map((r) => ({
      id: r.id as number, startedAt: r.started_at as string, finishedAt: (r.finished_at as string) ?? null, outcome: (r.outcome as string) ?? null,
      submitClicked: !!r.submit_clicked, screenshotPath: (r.screenshot_path as string) ?? null, error: (r.error as string) ?? null,
      formSnapshot: parse(r.form_snapshot_json, null),
    }));
  }
  screenshotPath(attemptId: number) {
    const r = this.db.prepare("SELECT screenshot_path FROM application_attempts WHERE id = ?").get(attemptId) as Row | undefined;
    return (r?.screenshot_path as string) ?? null;
  }
  recentFailures(limit = 50) {
    return (this.db.prepare("SELECT id, application_id, started_at, outcome, error FROM application_attempts WHERE error IS NOT NULL OR outcome IN ('failed','aborted','unverified') ORDER BY id DESC LIMIT ?").all(limit) as Row[]).map((r) => ({
      id: r.id as number, applicationId: r.application_id as number, startedAt: r.started_at as string, outcome: (r.outcome as string) ?? null, error: (r.error as string) ?? null,
    }));
  }
  hasSubmitClick(applicationId: number) {
    return !!this.db.prepare("SELECT 1 FROM application_attempts WHERE application_id = ? AND submit_clicked = 1 LIMIT 1").get(applicationId);
  }
}

/* ------------------------------------------------------------------ human actions */
function toAction(r: Row): HumanAction {
  return {
    id: r.id as number, applicationId: (r.application_id as number) ?? null, type: r.type as HumanAction["type"], message: r.message as string,
    details: parse(r.details_json, null), status: r.status as HumanAction["status"], createdAt: r.created_at as string, resolvedAt: (r.resolved_at as string) ?? null,
  };
}
class SqliteHumanActionRepository implements HumanActionRepository {
  constructor(private db: DB) {}
  open(a: { applicationId: number | null; type: HumanAction["type"]; message: string; details?: Record<string, unknown> }) {
    // Don't stack identical open actions for the same application.
    const existing = this.db.prepare("SELECT id FROM human_actions WHERE status = 'open' AND type = ? AND application_id IS ?").get(a.type, a.applicationId) as Row | undefined;
    if (existing) {
      this.db.prepare("UPDATE human_actions SET message = ?, details_json = ? WHERE id = ?").run(a.message, json(a.details), existing.id);
      return existing.id as number;
    }
    return Number(this.db.prepare("INSERT INTO human_actions (application_id, type, message, details_json, created_at) VALUES (?,?,?,?,?)")
      .run(a.applicationId, a.type, a.message, json(a.details), nowIso()).lastInsertRowid);
  }
  resolve(id: number, status: "resolved" | "dismissed" = "resolved") {
    this.db.prepare("UPDATE human_actions SET status = ?, resolved_at = ? WHERE id = ?").run(status, nowIso(), id);
  }
  list(status?: HumanAction["status"]) {
    const rows = status ? this.db.prepare("SELECT * FROM human_actions WHERE status = ? ORDER BY id DESC").all(status)
      : this.db.prepare("SELECT * FROM human_actions ORDER BY id DESC LIMIT 500").all();
    return (rows as Row[]).map(toAction);
  }
  openForApplication(applicationId: number) {
    return (this.db.prepare("SELECT * FROM human_actions WHERE application_id = ? AND status = 'open'").all(applicationId) as Row[]).map(toAction);
  }
}

/* ------------------------------------------------------------------ agent logs */
class SqliteAgentLogRepository implements AgentLogRepository {
  constructor(private db: DB) {}
  startRun(agent: string, trigger: string, applicationId: number | null = null) {
    return Number(this.db.prepare("INSERT INTO agent_runs (agent, trigger, status, application_id, started_at) VALUES (?,?, 'running', ?, ?)")
      .run(agent, trigger, applicationId, nowIso()).lastInsertRowid);
  }
  finishRun(id: number, status: "succeeded" | "failed", summary: string | null = null, error: string | null = null) {
    this.db.prepare("UPDATE agent_runs SET status = ?, summary = ?, error = ?, finished_at = ? WHERE id = ?").run(status, summary, error, nowIso(), id);
  }
  log(runId: number | null, agent: string, level: "debug" | "info" | "warn" | "error", message: string, data?: unknown) {
    this.db.prepare("INSERT INTO agent_logs (run_id, agent, level, message, data_json, created_at) VALUES (?,?,?,?,?,?)")
      .run(runId, agent, level, message, json(data), nowIso());
  }
  private toRun(r: Row) {
    return {
      id: r.id as number, agent: r.agent as string, trigger: r.trigger as string, status: r.status as "running" | "succeeded" | "failed",
      applicationId: (r.application_id as number) ?? null, summary: (r.summary as string) ?? null, error: (r.error as string) ?? null,
      startedAt: r.started_at as string, finishedAt: (r.finished_at as string) ?? null,
    };
  }
  recentRuns(limit = 50) { return (this.db.prepare("SELECT * FROM agent_runs ORDER BY id DESC LIMIT ?").all(limit) as Row[]).map((r) => this.toRun(r)); }
  runningRuns() { return (this.db.prepare("SELECT * FROM agent_runs WHERE status = 'running' ORDER BY id DESC").all() as Row[]).map((r) => this.toRun(r)); }
  recentLogs(limit = 200, agent?: string) {
    const rows = agent ? this.db.prepare("SELECT * FROM agent_logs WHERE agent = ? ORDER BY id DESC LIMIT ?").all(agent, limit)
      : this.db.prepare("SELECT * FROM agent_logs ORDER BY id DESC LIMIT ?").all(limit);
    return (rows as Row[]).map((r) => ({
      id: r.id as number, runId: (r.run_id as number) ?? null, agent: r.agent as string, level: r.level as string,
      message: r.message as string, data: parse(r.data_json, null), createdAt: r.created_at as string,
    }));
  }
}

class SqliteAuditRepository implements AuditRepository {
  constructor(private db: DB) {}
  record(actor: string, action: string, target: string | null = null, details?: unknown) {
    this.db.prepare("INSERT INTO audit_log (actor, action, target, details_json, created_at) VALUES (?,?,?,?,?)").run(actor, action, target, json(details), nowIso());
  }
  recent(limit = 200) {
    return (this.db.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?").all(limit) as Row[]).map((r) => ({
      id: r.id as number, actor: r.actor as string, action: r.action as string, target: (r.target as string) ?? null,
      details: parse(r.details_json, null), createdAt: r.created_at as string,
    }));
  }
}

class SqliteNotificationRepository implements NotificationRepository {
  constructor(private db: DB) {}
  create(kind: string, title: string, body: string) {
    return Number(this.db.prepare("INSERT INTO notifications (kind, title, body, created_at) VALUES (?,?,?,?)").run(kind, title, body, nowIso()).lastInsertRowid);
  }
  list(limit = 50, unreadOnly = false) {
    const rows = this.db.prepare(`SELECT * FROM notifications ${unreadOnly ? "WHERE read = 0" : ""} ORDER BY id DESC LIMIT ?`).all(limit) as Row[];
    return rows.map((r) => ({ id: r.id as number, kind: r.kind as string, title: r.title as string, body: r.body as string, read: !!r.read, createdAt: r.created_at as string }));
  }
  markRead(id: number) { this.db.prepare("UPDATE notifications SET read = 1 WHERE id = ?").run(id); }
}

class SqliteCommandRepository implements CommandRepository {
  constructor(private db: DB) {}
  private toCmd(r: Row): Command {
    return { id: r.id as number, type: r.type as Command["type"], payload: parse(r.payload_json, {}), status: r.status as string, result: (r.result as string) ?? null, createdAt: r.created_at as string };
  }
  enqueue(type: Command["type"], payload: Record<string, unknown> = {}) {
    return Number(this.db.prepare("INSERT INTO commands (type, payload_json, created_at) VALUES (?,?,?)").run(type, JSON.stringify(payload), nowIso()).lastInsertRowid);
  }
  claimNext() {
    return this.db.transaction(() => {
      const r = this.db.prepare("SELECT * FROM commands WHERE status = 'pending' ORDER BY id LIMIT 1").get() as Row | undefined;
      if (!r) return null;
      this.db.prepare("UPDATE commands SET status = 'running', started_at = ? WHERE id = ?").run(nowIso(), r.id);
      return this.toCmd({ ...r, status: "running" });
    })();
  }
  finish(id: number, status: "done" | "failed", result?: string) {
    this.db.prepare("UPDATE commands SET status = ?, result = ?, finished_at = ? WHERE id = ?").run(status, result ?? null, nowIso(), id);
  }
  recent(limit = 50) { return (this.db.prepare("SELECT * FROM commands ORDER BY id DESC LIMIT ?").all(limit) as Row[]).map((r) => this.toCmd(r)); }
}

class SqliteEmailRepository implements EmailRepository {
  constructor(private db: DB) {}
  isProcessed(id: string) { return !!this.db.prepare("SELECT 1 FROM processed_emails WHERE message_id = ?").get(id); }
  markProcessed(id: string, platform: string) {
    this.db.prepare("INSERT OR IGNORE INTO processed_emails (message_id, platform, processed_at) VALUES (?,?,?)").run(id, platform, nowIso());
  }
}

export function createSqliteRepositories(db: DB): Repositories {
  return {
    profiles: new SqliteProfileRepository(db),
    settings: new SqliteSettingsRepository(db),
    resumes: new SqliteResumeRepository(db),
    applications: new SqliteApplicationRepository(db),
    attempts: new SqliteAttemptRepository(db),
    humanActions: new SqliteHumanActionRepository(db),
    agentLogs: new SqliteAgentLogRepository(db),
    audit: new SqliteAuditRepository(db),
    notifications: new SqliteNotificationRepository(db),
    commands: new SqliteCommandRepository(db),
    emails: new SqliteEmailRepository(db),
  };
}
