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
