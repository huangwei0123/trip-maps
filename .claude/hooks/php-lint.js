#!/usr/bin/env node
// PostToolUse hook: run `php -l` on any .php file Claude just edited/wrote.
// Exit code 2 feeds the syntax error back to Claude so it fixes it.
const { execFileSync } = require("child_process");

let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  let file;
  try {
    file = JSON.parse(input)?.tool_input?.file_path;
  } catch {
    process.exit(0);
  }
  if (!file || !file.toLowerCase().endsWith(".php")) process.exit(0);
  try {
    execFileSync("php", ["-l", file], { stdio: "pipe" });
  } catch (e) {
    if (e.code === "ENOENT") process.exit(0); // php not installed: skip silently
    const out = `${e.stdout || ""}${e.stderr || ""}`.trim();
    process.stderr.write(`php -l failed for ${file}:\n${out}\n`);
    process.exit(2);
  }
});
