/** Canonical tech vocabulary with aliases, used for keyword extraction and skill matching. */
export const SKILL_ALIASES: Record<string, string[]> = {
  javascript: ["javascript", "js", "es6", "ecmascript"],
  typescript: ["typescript", "ts"],
  react: ["react", "react.js", "reactjs", "react 18", "react hooks"],
  "next.js": ["next.js", "nextjs", "next js"],
  redux: ["redux", "redux toolkit", "rtk"],
  zustand: ["zustand"],
  "react query": ["react query", "tanstack query"],
  "node.js": ["node.js", "nodejs", "node"],
  express: ["express", "express.js"],
  python: ["python"],
  fastapi: ["fastapi"],
  mongodb: ["mongodb", "mongo"],
  postgresql: ["postgresql", "postgres"],
  mysql: ["mysql"],
  sql: ["sql"],
  graphql: ["graphql", "apollo"],
  "rest api": ["rest", "rest api", "rest apis", "restful"],
  html: ["html", "html5"],
  css: ["css", "css3"],
  tailwind: ["tailwind", "tailwind css", "tailwindcss"],
  scss: ["scss", "sass"],
  "material ui": ["material ui", "mui", "material-ui"],
  "ant design": ["ant design", "antd", "ant design v6"],
  "shadcn/ui": ["shadcn", "shadcn/ui"],
  bootstrap: ["bootstrap"],
  "styled-components": ["styled-components", "styled components", "emotion"],
  "react router": ["react router", "react-router"],
  vite: ["vite"],
  webpack: ["webpack"],
  jest: ["jest"],
  "react testing library": ["react testing library", "testing library", "rtl"],
  playwright: ["playwright"],
  cypress: ["cypress"],
  sentry: ["sentry"],
  sonarqube: ["sonarqube", "sonar"],
  git: ["git", "github", "gitlab"],
  docker: ["docker"],
  kubernetes: ["kubernetes", "k8s"],
  aws: ["aws", "amazon web services"],
  gcp: ["gcp", "google cloud"],
  azure: ["azure"],
  jenkins: ["jenkins"],
  vercel: ["vercel"],
  "ci/cd": ["ci/cd", "ci cd", "continuous integration"],
  "design systems": ["design system", "design systems", "component library"],
  storybook: ["storybook"],
  "web performance": ["performance optimization", "web vitals", "core web vitals", "lighthouse", "code splitting", "lazy loading"],
  accessibility: ["accessibility", "a11y", "wcag"],
  "micro-frontends": ["micro-frontend", "micro frontends", "module federation"],
  "react native": ["react native"],
  angular: ["angular"],
  vue: ["vue", "vue.js", "nuxt"],
  svelte: ["svelte"],
  java: ["java", "spring boot", "spring"],
  go: ["golang"],
  "llm / ai tooling": ["llm", "openai", "claude", "chatgpt", "copilot", "cursor", "mcp", "model context protocol", "ai-assisted", "genai", "generative ai", "prompt engineering"],
  websockets: ["websocket", "websockets", "socket.io", "webrtc"],
  "d3 / charts": ["d3", "d3.js", "apexcharts", "chart.js", "recharts", "highcharts"],
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const PATTERNS = Object.entries(SKILL_ALIASES).map(([canon, aliases]) => ({
  canon,
  re: new RegExp(`(^|[^a-z0-9])(${aliases.map(escape).join("|")})(?=$|[^a-z0-9])`, "i"),
}));

/** Canonical skills mentioned in a text. */
export function extractSkills(text: string): string[] {
  const t = text.toLowerCase();
  return PATTERNS.filter((p) => p.re.test(t)).map((p) => p.canon);
}

/** Canonical skills the candidate has, from free-form skill strings. */
export function canonicalizeSkills(skills: string[]): Set<string> {
  return new Set(extractSkills(skills.join(" , ")));
}
