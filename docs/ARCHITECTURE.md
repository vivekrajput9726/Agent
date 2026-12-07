# Architecture

## Processes

```
┌──────────────────────────┐        SQLite (WAL)        ┌──────────────────────────────┐
│ Next.js dashboard        │ ◄────────────────────────► │ Worker (scripts/worker.ts)   │
│  app/ (server components │   applications, commands,  │  scheduler (node-cron)       │
│  + route handlers)       │   logs, actions, settings  │  command loop                │
│  never runs a browser,   │                            │  JobApplicationOrchestrator  │
│  never calls Claude      │                            │  Playwright (headed)         │
└──────────────────────────┘                            └──────────────────────────────┘
```

The dashboard only reads data and posts **commands** (rows in the `commands` table). The worker claims
commands and runs agents. This keeps long browser sessions and Claude calls out of web requests, and
means the API key and browser profiles live only in the worker's environment.

## Agents

| Agent | Responsibility | Repos it can touch | Services |
|---|---|---|---|
| JobDiscoveryAgent | Pull jobs from enabled sources, normalise, dedupe, store | applications, settings, profiles, emails | email |
| JobMatchingAgent | Score 0–100 with weighted rubric, explain, decide | applications, profiles, settings | llm |
| ResumeOptimizationAgent | Tailor resume from verified facts only, render PDF, version | applications, resumes, profiles | llm, files |
| ApplicationPreparationAgent | Open listing, verify, read & fill form, upload resume, validate | applications, attempts, profiles, resumes, humanActions | browser, llm, files |
| ApplicationSubmissionAgent | Policy gate, duplicate gate, daily limit, click Submit (only where allowed) | applications, attempts, settings, humanActions | browser |
| ApplicationVerificationAgent | Confirm via page, reference id, status page, email | applications, attempts, humanActions | browser, email |
| ApplicationTrackingAgent | Status updates (interviews/offers from email), daily summary | applications, humanActions, notifications | email, notifier |

Each agent extends `BaseAgent` (`agents/base.ts`), which gives it:
* a run record and persisted logs (`agent_runs`, `agent_logs`),
* a retry policy for transient errors only,
* `HumanActionRequired` handling: the agent stops and the item goes to **Action Required**,
* a context that contains **only** the repositories and services listed in its `permissions`.

The Claude client exposes only `structured()`: JSON validated against a Zod schema. No tools are given
to the model, so it cannot act; agents act on validated output.

## Platform access policy

| Platform | Discovery | Applying | Why |
|---|---|---|---|
| Greenhouse / Lever / Ashby | Public job-board APIs | Agent fills hosted form; auto-submit only if enabled in Settings and no CAPTCHA/declaration | Documented public APIs |
| LinkedIn | Job-alert emails, user-opened pages | Agent prepares, **user clicks Submit** | Terms prohibit scraping and automated applying; no public jobs API |
| Naukri | Job-alert emails, user-opened pages | Agent prepares, **user clicks Submit** | Same |
| Indeed | Job-alert emails, user-opened pages | Agent prepares, **user clicks Submit** | Same; Publisher API closed |

Hard rules enforced in code (`automation/blockers.ts`, `agents/submission.ts`):
never solve or evade CAPTCHA, MFA or bot checks; never log in for the user; never tick legal or
declaration checkboxes; never submit with an unanswered required field, an uncertain value, or a
possible duplicate; respect the daily limit.

## Data

SQLite through repository interfaces (`database/repositories/types.ts`). A PostgreSQL adapter only needs
to implement the same interfaces; services never import SQL.

## Folder map

```
app/            Next.js routes (dashboard pages + API route handlers)
components/     UI components
agents/         The seven agents + BaseAgent
orchestrator/   JobApplicationOrchestrator, scheduler, command loop
services/       Resume parsing/rendering, scoring rules, notifier, files
automation/     Playwright browser manager, form reader/filler, blocker detection
integrations/   claude/, platforms/ (greenhouse, lever, ashby, linkedin, naukri, indeed), email/
database/       Connection, migrations, repositories
prompts/        System prompts for Claude calls
types/          Domain, profile, settings types (Zod)
utils/          Logger, retry, rate limiter, parsing, crypto
config/         Environment schema
tests/          Vitest unit + integration tests, fixtures
scripts/        Worker entry point, key generation, CLI helpers
```

## Security model

- **One trusted user, one machine.** The dashboard is protected by `DASHBOARD_PASSWORD` (signed HMAC
  cookie, httpOnly, SameSite=Strict, 7 days; 5 failed logins lock sign-in for 15 minutes). `proxy.ts` is
  only an optimistic redirect. Every page, server action and file route re-verifies the session.
- **Least privilege between processes.** The dashboard never runs agents or opens browsers. It validates
  input with zod and enqueues a `command`. The worker is the only process that holds Claude credentials,
  IMAP/SMTP credentials and browser profiles.
- **Least privilege between agents.** Each agent declares the repositories and services it needs, and
  `BaseAgent` hands it a frozen context with only those. The submission agent is the only one with a
  path to click Submit, and it re-checks every policy gate first. Those gates are: profile confirmed,
  platform permits automation, autonomous switch or explicit approval, score, no open human actions, no
  previous submit click, no similar submission, salary floor, daily limit and tailored resume.
- **Model output is data.** Claude gets no tools. Every response is parsed against a zod schema, and resume
  facts are fact-checked against the original text before use.
- **Secrets and PII.** Secrets come only from the environment. Exported browser sessions are encrypted
  with AES-256-GCM. Files are 0600 in 0700 directories under `DATA_DIR`. Logs redact contact details and
  credentials. Errors shown in the UI strip keys, tokens and filesystem paths. The audit log records every
  user action and every submission.
- **Headers.** CSP (no third-party origins, `frame-ancestors 'none'`), X-Frame-Options DENY, nosniff,
  no-referrer, a restrictive Permissions-Policy, and HSTS in production.
