// Fails the build if dist/index.html contains anything the server's Content Security
// Policy would block: inline scripts or styles, inline event handlers, data: or
// external URLs (ADR 0003).
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../dist/index.html", import.meta.url), "utf8");
const problems = new Set();

for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (!/\bsrc\s*=/i.test(attributes) || body.trim() !== "") problems.add("inline <script>");
}
if (/<style\b/i.test(html)) problems.add("inline <style>");
if (/\sstyle\s*=/i.test(html)) problems.add("style attribute");
if (/\son[a-z]+\s*=/i.test(html)) problems.add("inline event handler");
if (/\b(?:src|href)\s*=\s*["']?(?:data:|https?:|\/\/)/i.test(html)) problems.add("data: or external URL");

if (problems.size > 0) {
  console.error(`dist/index.html breaks the Content Security Policy: ${[...problems].join(", ")}`);
  process.exit(1);
}
console.log("dist/index.html: no inline scripts, styles or external URLs.");
