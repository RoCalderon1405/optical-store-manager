// Claude Code hooks that run the fast code checks (registered in .claude/settings.json):
// when an agent finishes with changes in src/, and before `git push`.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || path.resolve(import.meta.dirname, "../..");
const fallow = path.resolve(import.meta.dirname, "../../node_modules/fallow/bin/fallow");
const input = JSON.parse(readFileSync(0, "utf8"));
// `git push`, also with options before `push` (`git -C dir push`) or after another command,
// and with the executable quoted (`& "git.exe" push`).
const PUSH = /\bgit(?:\.exe)?["']?(?:\s+-[cC]\s+(?:"[^"]*"|'[^']*'|\S+)|\s+--?[\w-]+(?:=\S+)?)*\s+push(?![\w-])/;

switch (input.hook_event_name) {
  case "Stop":
  case "SubagentStop":
    // `stop_hook_active`: this stop already follows a block, so blocking again could loop.
    // The planner and the reviewer are read-only: they could not fix what blocks them.
    if (!input.stop_hook_active && !["planner", "reviewer"].includes(input.agent_type) && srcChanged()) check();
    break;
  case "PreToolUse":
    if (PUSH.test(input.tool_input?.command ?? "")) check();
    break;
}

function srcChanged() {
  const git = spawnSync("git", ["status", "--porcelain", "--", "src"], { cwd: root, encoding: "utf8" });
  // If git cannot tell, check anyway.
  return git.status !== 0 || git.stdout.trim() !== "";
}

function check() {
  const args = [fallow, "--root", root, "--skip-analyses", "health", "--no-cache", "--quiet", "--format", "compact"];
  const run = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, FALLOW_TELEMETRY: "off" },
  });
  if (run.status === 0) return;
  const lines = `${run.stdout}\n${run.stderr}`.split(/\r?\n/).filter((line) => line.trim());
  console.error(
    ["Code checks failed. Fix this (details: `npm run check:code`); if fallow is missing, run `npm ci`.", ...lines.slice(0, 15)].join("\n"),
  );
  process.exitCode = 2;
}
