import { readFileSync } from "node:fs";
import { upstreamPassword } from "./credentials.mjs";

// Run only in a trusted admin environment. Inputs and output are secrets.
const { email, testerPassword } = JSON.parse(readFileSync(0, "utf8"));
if (typeof email !== "string" || !email.trim() || typeof testerPassword !== "string" ||
    testerPassword.length < 16 || testerPassword.length > 256) {
  throw new Error("Provide an email and an individual tester password of 16–256 characters.");
}
process.stdout.write(await upstreamPassword(process.env.BETA_PASSWORD_KEY, email, testerPassword));
