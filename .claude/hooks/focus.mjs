// Claude Code hooks that keep sessions on the approved plan (registered in .claude/settings.json).
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.env.CLAUDE_PROJECT_DIR || path.resolve(import.meta.dirname, "../..");
const input = JSON.parse(readFileSync(0, "utf8"));

switch (input.hook_event_name) {
  case "SessionStart":
    showFocus();
    break;
  case "PreToolUse":
    if (["Edit", "Write"].includes(input.tool_name)) guardEdit(input.tool_input?.file_path);
    break;
}

function showFocus() {
  let lines = [];
  try {
    lines = readFileSync(path.join(root, "docs/STATUS.md"), "utf8").split(/\r?\n/);
  } catch {
    // A missing file is reported below; a session must never fail to start.
  }
  const stage = lines.find((line) => line.startsWith("**Current stage:**"));
  const start = lines.findIndex((line) => line.trimEnd() === "## Next step");
  if (!stage || start < 0) {
    console.log("Focus notice: docs/STATUS.md is missing, or lacks '**Current stage:**' or '## Next step'.");
    return;
  }
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  const section = lines.slice(start, end < 0 ? undefined : end);
  console.log(["This is the approved focus (docs/STATUS.md); stay on it.", stage, ...section].join("\n").trimEnd());
}

function guardEdit(file) {
  if (!file) return;
  // Lower case on both sides because Windows paths ignore case. Outside paths start with ".." or a drive.
  const normalize = (p) => p.replaceAll("\\", "/").toLowerCase();
  const base = path.resolve(normalize(root));
  const target = normalize(path.relative(base, path.resolve(base, normalize(file))));
  const inside = (...folders) => folders.some((folder) => target.startsWith(`${folder}/`));

  if (inside("src/server", "migrations")) {
    block("Blocked: phase 1 code, being retired. Do not build on it; delete it with `git rm` when its stage arrives.");
  } else if (!input.agent_id && inside("src", "test", "e2e", "browser-tests", "disenos")) {
    block("Blocked: the main session does not edit app code. Delegate this change to the `developer` agent.");
  }
}

function block(reason) {
  console.error(reason);
  process.exitCode = 2;
}
