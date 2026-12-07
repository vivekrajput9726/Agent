"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAuth } from "@/lib/server/auth";
import { repos } from "@/lib/server/data";
import { getEnv } from "@/config/env";
import { FileStore } from "@/services/files";
import { ResumeService } from "@/services/resume/resumeService";
import { boardFromUrl } from "@/integrations/platforms/boards";
import { APPLICATION_STATUSES, type ApplicationStatus } from "@/types/domain";
import { CandidateProfileSchema, type CandidateProfile } from "@/types/profile";
import { AppSettingsSchema } from "@/types/settings";
import { parseExperience, parseSalary, detectWorkMode } from "@/utils/parsing";
import { safeErrorMessage } from "@/utils/errors";

/**
 * Every action: authenticate, validate input with Zod, write an audit record.
 * Actions never run agents or the browser; they enqueue commands for the worker.
 */

const Id = z.coerce.number().int().positive();
const lines = (v: FormDataEntryValue | null) => String(v ?? "").split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
const textOrNull = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim(); return s ? s : null; };
const numOrNull = (v: FormDataEntryValue | null) => { const s = String(v ?? "").trim(); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const boolOrNull = (v: FormDataEntryValue | null) => (v === "yes" ? true : v === "no" ? false : null);

export async function runDiscoveryNow() {
  await requireAuth();
  repos().commands.enqueue("run_discovery", { trigger: "manual" });
  repos().audit.record("user", "discovery.run_now");
  revalidatePath("/");
}

export async function checkEmailNow() {
  await requireAuth();
  repos().commands.enqueue("check_email");
  revalidatePath("/monitor");
}

export async function sendSummaryNow() {
  await requireAuth();
  repos().commands.enqueue("daily_summary");
  revalidatePath("/");
}

export async function shortlistJob(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  repos().applications.updateStatus(id, "Shortlisted", { actionReason: "Shortlisted by you" });
  repos().audit.record("user", "job.shortlist", `application:${id}`);
  revalidatePath("/jobs");
}

export async function rejectJob(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  repos().applications.updateStatus(id, "Rejected", { actionReason: "Rejected by you" });
  for (const a of repos().humanActions.openForApplication(id)) repos().humanActions.resolve(a.id, "dismissed");
  repos().audit.record("user", "job.reject", `application:${id}`);
  revalidatePath("/jobs");
}

/** Prepare (tailor + fill / kit). Never submits. */
export async function prepareApplication(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  repos().commands.enqueue("prepare_application", { applicationId: id });
  repos().audit.record("user", "application.prepare", `application:${id}`);
  revalidatePath(`/jobs/${id}`);
}

/** Explicit, per-application approval to submit (ATS forms only; gates still apply). */
export async function approveAndSubmit(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  if (formData.get("confirm") !== "yes") throw new Error("Confirmation required");
  repos().commands.enqueue("submit_application", { applicationId: id, approvedByUser: true });
  repos().audit.record("user", "application.approve_submit", `application:${id}`);
  revalidatePath(`/jobs/${id}`);
}

/** The user applied themselves (LinkedIn/Naukri/Indeed kit flow). */
export async function markAppliedByUser(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  const ref = textOrNull(formData.get("reference"));
  repos().applications.markSubmitted(id, { confirmation: "Submitted by you", referenceId: ref, method: "user_confirmed", verified: true });
  for (const a of repos().humanActions.openForApplication(id)) repos().humanActions.resolve(a.id);
  repos().audit.record("user", "application.mark_applied", `application:${id}`, { ref });
  revalidatePath(`/jobs/${id}`);
}

export async function setStatus(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  const status = z.enum(APPLICATION_STATUSES).parse(formData.get("status")) as ApplicationStatus;
  repos().applications.updateStatus(id, status, { actionReason: "Updated by you" });
  repos().audit.record("user", "application.set_status", `application:${id}`, { status });
  revalidatePath(`/jobs/${id}`);
}

/** Paste the full description for a job that came from an alert email, then re-score. */
export async function saveJobDescription(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  const description = z.string().trim().min(100, "Paste the full job description").max(50000).parse(formData.get("description"));
  const salaryRaw = textOrNull(formData.get("salary"));
  const r = repos();
  const app = r.applications.get(id);
  if (!app) throw new Error("not found");
  r.applications.updateJobDetails(id, {
    description, descriptionComplete: true,
    requiredExperience: parseExperience(description) ?? undefined,
    workMode: app.workMode === "unknown" ? detectWorkMode(app.location, description.slice(0, 2000)) : app.workMode,
    ...(salaryRaw ? { salary: parseSalary(salaryRaw) } : {}),
  });
  r.applications.updateStatus(id, "Discovered");
  for (const a of r.humanActions.openForApplication(id)) if (a.type === "capture_job_details") r.humanActions.resolve(a.id);
  r.commands.enqueue("run_matching", { applicationId: id });
  r.audit.record("user", "job.description_added", `application:${id}`);
  revalidatePath(`/jobs/${id}`);
}

/** Add a job by URL + pasted description (any site). */
export async function addManualJob(formData: FormData) {
  await requireAuth();
  const { detectPlatformFromUrl, externalIdFromUrl } = await import("@/integrations/platforms/emailAlerts");
  const url = z.string().url().parse(formData.get("url"));
  const title = z.string().trim().min(2).parse(formData.get("title"));
  const company = z.string().trim().min(1).parse(formData.get("company"));
  const description = z.string().trim().min(100).max(50000).parse(formData.get("description"));
  const location = textOrNull(formData.get("location"));
  const r = repos();
  const res = r.applications.insertDiscovered(r.profiles.get().id, {
    platform: detectPlatformFromUrl(url), externalJobId: externalIdFromUrl(url), url, applyUrl: url, companyName: company, companyInfo: null,
    title, description, descriptionComplete: true, location, workMode: detectWorkMode(location, description.slice(0, 2000)),
    salary: parseSalary(textOrNull(formData.get("salary"))), requiredExperience: parseExperience(description), employmentType: null, postedAt: null, source: "manual",
  });
  if (res.inserted) r.commands.enqueue("run_matching", { applicationId: res.id });
  r.audit.record("user", "job.add_manual", `application:${res.id}`);
  redirect(`/jobs/${res.id}`);
}

export async function resolveAction(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  const status = formData.get("status") === "dismissed" ? "dismissed" : "resolved";
  repos().humanActions.resolve(id, status);
  repos().audit.record("user", `action.${status}`, `action:${id}`);
  revalidatePath("/monitor");
}

/** Save a user-approved answer so the agent can reuse it. */
export async function addAnswer(formData: FormData) {
  await requireAuth();
  const topic = z.string().trim().min(2).max(120).parse(formData.get("topic"));
  const patterns = lines(formData.get("patterns"));
  const answer = z.string().trim().min(1).max(2000).parse(formData.get("answer"));
  if (!patterns.length) throw new Error("At least one question phrasing is required");
  const r = repos();
  const p = r.profiles.get();
  r.profiles.save({ ...p, answerBank: [...p.answerBank, { id: `a${Date.now()}`, topic, patterns, answer }] });
  r.audit.record("user", "profile.answer_added", topic);
  revalidatePath("/profile");
}

export async function removeAnswer(formData: FormData) {
  await requireAuth();
  const id = z.string().parse(formData.get("id"));
  const r = repos();
  const p = r.profiles.get();
  r.profiles.save({ ...p, answerBank: p.answerBank.filter((a) => a.id !== id) });
  revalidatePath("/profile");
}

export async function saveProfile(formData: FormData) {
  await requireAuth();
  const r = repos();
  const p = r.profiles.get();
  const floors = lines(formData.get("salaryFloors")).map((l) => {
    const [label, patterns, min] = l.split("|").map((s) => s.trim());
    return { label, locationPatterns: (patterns ?? "").split(";").map((s) => s.trim()).filter(Boolean), minLpa: Number(min) };
  });
  const next: CandidateProfile = CandidateProfileSchema.parse({
    ...p,
    contact: {
      fullName: textOrNull(formData.get("fullName")), email: textOrNull(formData.get("email")), phone: textOrNull(formData.get("phone")),
      city: textOrNull(formData.get("city")), country: textOrNull(formData.get("country")), linkedinUrl: textOrNull(formData.get("linkedinUrl")),
      githubUrl: textOrNull(formData.get("githubUrl")), portfolioUrl: textOrNull(formData.get("portfolioUrl")),
    },
    headline: textOrNull(formData.get("headline")),
    totalExperienceYears: numOrNull(formData.get("totalExperienceYears")),
    skills: { technical: lines(formData.get("technical")), aiTools: lines(formData.get("aiTools")), confirmedNotOnResume: lines(formData.get("confirmedNotOnResume")) },
    preferences: {
      ...p.preferences,
      targetRoles: lines(formData.get("targetRoles")), searchKeywords: lines(formData.get("searchKeywords")), preferredLocations: lines(formData.get("preferredLocations")),
      workModes: formData.getAll("workModes").map(String),
      expectedSalaryMinLpa: numOrNull(formData.get("expectedSalaryMinLpa")), expectedSalaryMaxLpa: numOrNull(formData.get("expectedSalaryMaxLpa")),
      salaryFloors: floors, remoteSalaryFloorLpa: numOrNull(formData.get("remoteSalaryFloorLpa")), defaultSalaryFloorLpa: numOrNull(formData.get("defaultSalaryFloorLpa")),
    },
    sensitive: {
      noticePeriodDays: numOrNull(formData.get("noticePeriodDays")), currentCtcLpa: numOrNull(formData.get("currentCtcLpa")),
      willingToRelocate: boolOrNull(formData.get("willingToRelocate")), workAuthorizationIndia: boolOrNull(formData.get("workAuthorizationIndia")),
      requiresSponsorship: boolOrNull(formData.get("requiresSponsorship")),
    },
    confirmedByCandidateAt: formData.get("confirm") === "yes" ? new Date().toISOString() : p.confirmedByCandidateAt,
  });
  r.profiles.save(next);
  if (formData.get("confirm") === "yes") for (const a of r.humanActions.list("open")) if (a.type === "uncertain_profile_data" && !a.applicationId) r.humanActions.resolve(a.id);
  r.audit.record("user", "profile.save");
  revalidatePath("/profile");
}

export async function saveSettings(formData: FormData) {
  await requireAuth();
  const r = repos();
  const s = r.settings.get();
  const platforms = { ...s.platforms };
  for (const key of Object.keys(platforms) as Array<keyof typeof platforms>) {
    platforms[key] = { ...platforms[key], enabled: formData.get(`${key}.enabled`) === "on", autoSubmit: ["greenhouse", "lever", "ashby"].includes(key) && formData.get(`${key}.autoSubmit`) === "on" };
  }
  const boards = { greenhouse: [] as string[], lever: [] as string[], ashby: [] as string[] };
  for (const entry of lines(formData.get("boards"))) {
    const fromUrl = boardFromUrl(entry);
    if (fromUrl) boards[fromUrl.platform].push(fromUrl.board);
    else {
      const [plat, board] = entry.split(":").map((x) => x.trim());
      if ((plat === "greenhouse" || plat === "lever" || plat === "ashby") && board) boards[plat].push(board);
    }
  }
  const next = AppSettingsSchema.parse({
    ...s,
    platforms,
    atsBoards: { greenhouse: [...new Set(boards.greenhouse)], lever: [...new Set(boards.lever)], ashby: [...new Set(boards.ashby)] },
    schedule: { ...s.schedule, discoveryCrons: lines(formData.get("discoveryCrons")), dailySummaryCron: String(formData.get("dailySummaryCron") ?? s.schedule.dailySummaryCron) },
    matching: { autoApplyMinScore: Number(formData.get("autoApplyMinScore")), shortlistMinScore: Number(formData.get("shortlistMinScore")), maxExperienceGapYears: Number(formData.get("maxExperienceGapYears")) },
    applications: { dailyLimit: Number(formData.get("dailyLimit")), autonomousSubmission: formData.get("autonomousSubmission") === "on", headedBrowser: formData.get("headedBrowser") === "on" },
    notifications: { dashboard: true, email: formData.get("emailNotifications") === "on", emailTo: textOrNull(formData.get("emailTo")) },
  });
  r.settings.save(next);
  r.audit.record("user", "settings.save", null, { autonomousSubmission: next.applications.autonomousSubmission, dailyLimit: next.applications.dailyLimit });
  revalidatePath("/settings");
}

export async function clearBrowserSession(formData: FormData) {
  await requireAuth();
  const profile = z.string().regex(/^[a-z0-9_-]+$/i).parse(formData.get("profile"));
  repos().commands.enqueue("clear_browser_session", { profile });
  revalidatePath("/settings");
}

export async function openAssistBrowser(formData: FormData) {
  await requireAuth();
  const url = textOrNull(formData.get("url"));
  if (url) z.string().url().parse(url);
  repos().commands.enqueue("open_login_session", { profile: "assist", url: url ?? "about:blank" });
  revalidatePath("/settings");
}

export async function captureOpenJob() {
  await requireAuth();
  repos().commands.enqueue("capture_job", { profile: "assist" });
  revalidatePath("/jobs");
}

const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export async function uploadResume(formData: FormData) {
  await requireAuth();
  const file = formData.get("resume");
  if (!(file instanceof File) || file.size === 0) redirect("/resumes?error=Choose%20a%20PDF%20or%20DOCX%20file");
  if (file.size > MAX_RESUME_BYTES) redirect("/resumes?error=Resume%20must%20be%20under%205%20MB");
  const env = getEnv();
  const r = repos();
  try {
    const svc = new ResumeService(r, new FileStore(env.dataDir));
    const res = await svc.uploadOriginal(r.profiles.get().id, file.name, Buffer.from(await file.arrayBuffer()));
    r.commands.enqueue("parse_resume", { versionId: res.versionId });
  } catch (e) {
    redirect(`/resumes?error=${encodeURIComponent(safeErrorMessage(e))}`);
  }
  revalidatePath("/resumes");
}

export async function setActiveResume(formData: FormData) {
  await requireAuth();
  const id = Id.parse(formData.get("id"));
  repos().resumes.setActiveOriginal(id);
  repos().audit.record("user", "resume.set_active", `resume:${id}`);
  revalidatePath("/resumes");
}

export async function markNotificationRead(formData: FormData) {
  await requireAuth();
  repos().notifications.markRead(Id.parse(formData.get("id")));
  revalidatePath("/");
}
