import type { Page } from "playwright";
import type { FormField } from "./forms";

/**
 * In-memory map of applications whose form is filled and waiting in an open browser tab.
 * Preparation puts a page here; submission takes it. If the worker restarts, the entry is gone and
 * the application is simply prepared again (nothing is ever submitted from a stale page).
 */
export interface PreparedSession {
  applicationId: number;
  attemptId: number;
  page: Page;
  fields: FormField[];
  preparedAt: number;
}

const sessions = new Map<number, PreparedSession>();
const MAX_AGE_MS = 30 * 60 * 1000;

export const preparedSessions = {
  put(s: PreparedSession) { sessions.set(s.applicationId, s); },
  get(applicationId: number): PreparedSession | null {
    const s = sessions.get(applicationId);
    if (!s) return null;
    if (Date.now() - s.preparedAt > MAX_AGE_MS || s.page.isClosed()) { sessions.delete(applicationId); return null; }
    return s;
  },
  delete(applicationId: number) { sessions.delete(applicationId); },
};
