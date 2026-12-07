// Checks this machine's settings the way a live server would be checked (T29.2, T29.7).
//   npm run env:check              checks as a live server (NODE_ENV=production rules)
//   npm run env:check -- --dev     only the problems that break development
import "./_env";
import { checkEnv, hasErrors } from "../src/lib/ops/env";

const production = !process.argv.includes("--dev");
const problems = checkEnv(process.env, production);
if (problems.length === 0) console.log("Settings look sound.");
for (const p of problems) console.log(`${p.level === "error" ? "ERROR" : "warn "}  ${p.key}: ${p.message}`);
process.exitCode = hasErrors(problems) ? 1 : 0;
