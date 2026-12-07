import fs from "node:fs";
import { seedFromResume } from "./seed-from-resume";
import { getRepositories } from "@/database";
import { CandidateProfileSchema } from "@/types/profile";

const [cmd, ...args] = process.argv.slice(2);

async function main() {
  switch (cmd) {
    case "seed-resume":
      if (!args[0]) throw new Error("usage: seed-resume <resume.pdf|docx> [structured.json]");
      await seedFromResume(args[0], args[1]);
      break;
    case "export-profile": {
      const p = getRepositories().profiles.get();
      fs.writeFileSync(args[0], JSON.stringify(p, null, 2), { mode: 0o600 });
      console.log(`Profile written to ${args[0]}`);
      break;
    }
    case "import-profile": {
      const p = CandidateProfileSchema.parse(JSON.parse(fs.readFileSync(args[0], "utf8")));
      getRepositories().profiles.save(p);
      getRepositories().audit.record("user", "profile.import", args[0]);
      console.log("Profile imported.");
      break;
    }
    default:
      console.log("Commands: seed-resume <file> [structured.json] | export-profile <out.json> | import-profile <in.json>");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
