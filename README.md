# Job Application Agent

A personal, self-hosted agent that finds software jobs in India and remote roles, scores them against
your verified profile, tailors your resume per job, fills applications, verifies submissions and tracks
everything in one dashboard.

Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the design and the platform access policy.

## Quick start

```bash
npm install
cp .env.example .env.local      # fill in ANTHROPIC_API_KEY, SESSION_ENCRYPTION_KEY, DASHBOARD_PASSWORD
npx playwright install chromium # or set BROWSER_EXECUTABLE_PATH to an installed Chrome
npm run dev                     # dashboard on http://localhost:3000
npm run worker                  # in a second terminal: scheduler + agents + browser
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dashboard (Next.js) |
| `npm run worker` | Background worker: schedules, commands, agents |
| `npm test` | Unit and integration tests |
| `npm run typecheck` | TypeScript |
| `npm run gen:key` | Generate a SESSION_ENCRYPTION_KEY |
