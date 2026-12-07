import { seedFromResume } from "./seed-from-resume";

const [cmd, ...args] = process.argv.slice(2);

async function main() {
  switch (cmd) {
    case "seed-resume":
      if (!args[0]) throw new Error("usage: seed-resume <resume.pdf|docx> [structured.json]");
      await seedFromResume(args[0], args[1]);
      break;
    default:
      console.log("Commands: seed-resume");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
