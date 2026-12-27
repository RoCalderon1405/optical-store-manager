import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const script = path.join(import.meta.dirname, "focus.mjs");
const root = mkdtempSync(path.join(tmpdir(), "focus-"));
mkdirSync(path.join(root, "docs"));
after(() => rmSync(root, { recursive: true, force: true }));

function run(input) {
  return spawnSync(process.execPath, [script], {
    input: JSON.stringify(input),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  });
}

const edit = (file_path, extra = {}) =>
  run({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path }, ...extra });
const subagent = { agent_id: "a1", agent_type: "developer" };
const inRoot = (file) => path.join(root, file);

function assertBlocked(result, reason) {
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, reason);
}

function assertAllowed(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
}

test("main session cannot edit app code", () => {
  for (const file of ["src/app/ui.tsx", "test/a.test.ts", "e2e/a.spec.ts", "browser-tests/a.ts", "disenos/a.tsx"]) {
    assertBlocked(edit(inRoot(file)), /developer/);
  }
  assertBlocked(run({ hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: "src/a.ts" } }), /developer/);
});

test("subagent can edit app code", () => {
  assertAllowed(edit(inRoot("src/app/ui.tsx"), subagent));
});

test("main session with only agent_type is still blocked", () => {
  assertBlocked(edit(inRoot("src/app/ui.tsx"), { agent_type: "orchestrator" }), /developer/);
});

test("no agent can edit phase 1 code or migrations", () => {
  const files = [
    inRoot("src/server/index.ts"),
    "src\\server\\index.ts",
    inRoot("SRC/Server/index.ts"),
    inRoot("src/server/index.ts").toUpperCase(),
    `${root}/src/app/../server/index.ts`,
    "docs/../src/server/index.ts",
    inRoot("migrations/0001.sql"),
    "Migrations\\meta\\journal.json",
  ];
  for (const file of files) {
    assertBlocked(edit(file, subagent), /git rm/);
    assertBlocked(edit(file), /git rm/);
  }
});

test("other files are allowed", () => {
  assertAllowed(edit(inRoot("docs/STATUS.md")));
  assertAllowed(edit(path.join(root, "..", "outside", "src", "app.ts")));
  assertAllowed(edit("../src/server/index.ts"));
  assertAllowed(edit(inRoot("src/server-notes.ts"), subagent));
  assertAllowed(edit(inRoot("srcs/a.ts")));
});

test("session start prints only the stage and the next step", () => {
  const status = [
    "# Status",
    "",
    "**Current stage:** B",
    "",
    "## Done",
    "Old work",
    "",
    "## Next step",
    "Build the list.",
    "",
    "### Detail",
    "Keep it small.",
    "",
    "## Pending",
    "Later work",
  ];
  for (const eol of ["\n", "\r\n"]) {
    writeFileSync(inRoot("docs/STATUS.md"), status.join(eol));
    const { status: code, stdout } = run({ hook_event_name: "SessionStart", source: "compact" });
    assert.equal(code, 0);
    assert.deepEqual(stdout.trimEnd().split("\n").slice(1), [
      "**Current stage:** B",
      "## Next step",
      "Build the list.",
      "",
      "### Detail",
      "Keep it small.",
    ]);
    assert.match(stdout, /^This is the approved focus/);
  }
});

test("session start does not fail without the file or the section", () => {
  for (const content of [null, "# Status\n**Current stage:** B\n"]) {
    rmSync(inRoot("docs/STATUS.md"), { force: true });
    if (content) writeFileSync(inRoot("docs/STATUS.md"), content);
    const { status, stdout } = run({ hook_event_name: "SessionStart" });
    assert.equal(status, 0);
    assert.match(stdout, /Focus notice/);
  }
});
