/**
 * Ordered SQL migrations. Kept as plain, mostly portable SQL so a PostgreSQL implementation of the
 * repository interfaces can reuse the same shape (INTEGER PRIMARY KEY -> SERIAL/IDENTITY, TEXT dates
 * -> TIMESTAMPTZ, JSON text -> JSONB).
 */
export const MIGRATIONS: Array<{ id: number; name: string; sql: string }> = [
  {
    id: 1,
    name: "initial",
    sql: `
CREATE TABLE candidate_profiles (
  id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,                -- JSON CandidateProfile
  updated_at TEXT NOT NULL
);

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,                -- JSON AppSettings
  updated_at TEXT NOT NULL
);

CREATE TABLE resume_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('original','customized')),
  parent_id INTEGER REFERENCES resume_versions(id),
  application_id INTEGER,
  label TEXT NOT NULL,
  file_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  extracted_text TEXT,
  content_json TEXT,                 -- structured resume content used to render the PDF
  keywords_json TEXT,
  change_notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_resume_candidate ON resume_versions(candidate_id, kind);

CREATE TABLE applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL,
  platform TEXT NOT NULL,
  external_job_id TEXT,
  job_url TEXT NOT NULL,
  apply_url TEXT,
  canonical_url TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,          -- normalised platform|company|title
  company_name TEXT NOT NULL,
  company_info TEXT,
  job_title TEXT NOT NULL,
  job_description TEXT,
  description_complete INTEGER NOT NULL DEFAULT 0,
  location TEXT,
  work_mode TEXT NOT NULL DEFAULT 'unknown',
  salary_json TEXT NOT NULL,
  salary_min_lpa REAL,
  salary_max_lpa REAL,
  required_experience TEXT,
  required_experience_min_years REAL,
  required_experience_max_years REAL,
  employment_type TEXT,
  posted_at TEXT,
  source TEXT,
  match_score INTEGER,
  match_band TEXT,
  match_decision TEXT,
  match_explanation TEXT,
  resume_version_id INTEGER REFERENCES resume_versions(id),
  customized_resume_path TEXT,
  status TEXT NOT NULL,
  action_reason TEXT,
  application_date TEXT,
  submission_confirmation TEXT,
  application_reference_id TEXT,
  verification_method TEXT,
  error_log TEXT,
  discovered_at TEXT NOT NULL,
  last_updated TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_app_canonical ON applications(candidate_id, canonical_url);
CREATE UNIQUE INDEX ux_app_external ON applications(candidate_id, platform, external_job_id) WHERE external_job_id IS NOT NULL;
CREATE INDEX idx_app_dedupe ON applications(candidate_id, dedupe_key);
CREATE INDEX idx_app_status ON applications(status);
CREATE INDEX idx_app_discovered ON applications(discovered_at);

CREATE TABLE match_evaluations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  band TEXT NOT NULL,
  decision TEXT NOT NULL,
  breakdown_json TEXT NOT NULL,
  explanation TEXT NOT NULL,
  method TEXT NOT NULL,              -- 'claude' | 'rules'
  model TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE application_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  outcome TEXT,                      -- prepared | submitted | handed_off | failed | aborted
  submit_clicked INTEGER NOT NULL DEFAULT 0,
  form_snapshot_json TEXT,           -- fields seen and values filled (no secrets)
  screenshot_path TEXT,
  error TEXT
);

CREATE TABLE human_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER REFERENCES applications(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  details_json TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX idx_actions_status ON human_actions(status);

CREATE TABLE agent_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent TEXT NOT NULL,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','succeeded','failed')),
  application_id INTEGER,
  summary TEXT,
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX idx_runs_started ON agent_runs(started_at);

CREATE TABLE agent_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER REFERENCES agent_runs(id) ON DELETE CASCADE,
  agent TEXT NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL,
  data_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_logs_created ON agent_logs(created_at);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,               -- 'user' | agent name
  action TEXT NOT NULL,
  target TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- Commands posted by the dashboard and executed by the worker process.
CREATE TABLE commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  payload_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','failed')),
  result TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX idx_commands_status ON commands(status);

-- Processed alert emails, so the same email is never ingested twice.
CREATE TABLE processed_emails (
  message_id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  processed_at TEXT NOT NULL
);
`,
  },
];
