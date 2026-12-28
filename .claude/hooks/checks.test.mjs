// The code checks and their hooks, on a throwaway project that uses the real rules.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";

const script = path.join(import.meta.dirname, "checks.mjs");
const repo = path.resolve(import.meta.dirname, "../..");
const root = mkdtempSync(path.join(tmpdir(), "checks-"));
after(() => rmSync(root, { recursive: true, force: true }));

const block = (name) => `export function ${name}(prices: number[]) {
  let total = 0;
  for (const price of prices) {
    if (!Number.isInteger(price)) throw new Error("Whole cents only");
    if (price < 0) continue;
    total += price * 2 + Math.round(price / 3);
  }
  return { total, count: prices.length, average: total / (prices.length || 1) };
}
`;

// A small project that passes: each file is one a planted case changes or imports.
const clean = {
  "package.json": `{ "name": "fixture", "private": true, "type": "module" }`,
  "index.html": `<script type="module" src="/src/app/main.ts"></script>`,
  "src/app/main.ts": `import { openDatabase } from "../core/database/connection";
import { view } from "../modules/a/screens/view";
import { act } from "../modules/b/use-cases";
import { shared } from "../shared/s";
import { appValue } from "./value";

console.log(openDatabase(), view, act, shared, appValue);
`,
  "src/app/value.ts": `export const appValue = 1;\n`,
  "src/core/database/connection.ts": `export const openDatabase = () => new Worker("w.js");\n`,
  "src/shared/s.ts": `export const shared = 1;\n`,
  "src/common/c.ts": `export const common = 1;\n`,
  "src/modules/a/domain.ts": `export const rule = 1;\n`,
  "src/modules/a/repository.ts": `export const query = 1;\n`,
  "src/modules/a/use-cases.ts": `import { rule } from "./domain";\nimport { query } from "./repository";\nexport const use = rule + query;\n`,
  "src/modules/a/screens/view.ts": `import { use } from "../use-cases";\nimport { common } from "../../../common/c";\nexport const view = use + common;\n`,
  "src/modules/b/use-cases.ts": `import { use } from "../a/use-cases";\nexport const act = use;\n`,
};

function write(file, content) {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

/** Adds an import and a use of it, so the only problem left is the planted one. */
const plant = (file, from, name) => write(file, `import { ${name} } from "${from}";\nconsole.log(${name});\n${clean[file]}`);

beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
  for (const [file, content] of Object.entries(clean)) write(file, content);
  for (const file of [".fallowrc.json", "fallow-layers.json"]) copyFileSync(path.join(repo, file), path.join(root, file));
});

function run(input) {
  return spawnSync(process.execPath, [script], {
    input: JSON.stringify(input),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
  });
}

const push = (command = "git push", tool_name = "Bash") =>
  run({ hook_event_name: "PreToolUse", tool_name, tool_input: { command } });
const stop = (extra = {}) => run({ hook_event_name: "Stop", stop_hook_active: false, ...extra });

function assertFails(result, reason) {
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, reason);
}

function assertPasses(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
}

test("a project within the rules passes", () => {
  assertPasses(push());
});

const violations = [
  ["shared imports common", "src/shared/s.ts", "../common/c", "common", /boundary/],
  ["core imports a module", "src/core/database/connection.ts", "../../modules/a/domain", "rule", /boundary/],
  ["common imports core", "src/common/c.ts", "../core/database/connection", "openDatabase", /boundary/],
  ["a module imports another one's repository", "src/modules/b/use-cases.ts", "../a/repository", "query", /boundary/],
  ["a module imports the app", "src/modules/a/repository.ts", "../../app/value", "appValue", /never-app/],
  ["domain imports repository", "src/modules/a/domain.ts", "./repository", "query", /domain-is-pure/],
  ["domain imports React", "src/modules/a/domain.ts", "react", "useState", /domain-is-pure/],
  ["repository imports use-cases", "src/modules/a/repository.ts", "./use-cases", "use", /repository-is-inner/],
  ["use-cases import screens", "src/modules/a/use-cases.ts", "./screens/view", "view", /use-cases-without-screens/],
  ["a screen imports repository", "src/modules/a/screens/view.ts", "../repository", "query", /screens-without-repository/],
  ["a second SQLite", "src/modules/a/repository.ts", "@sqlite.org/sqlite-wasm", "sqlite", /one-database/],
];
for (const [name, file, from, imported, reason] of violations) {
  test(`detects: ${name}`, () => {
    plant(file, from, imported);
    assertFails(push(), reason);
  });
}

test("detects a second database connection", () => {
  write("src/modules/a/use-cases.ts", `${clean["src/modules/a/use-cases.ts"]}import { openDatabase } from "../../core/database/connection";\nexport const again = () => openDatabase();\n`);
  assertFails(push(), /open-from-app/);
  write("src/modules/a/use-cases.ts", `${clean["src/modules/a/use-cases.ts"]}export const again = () => new Worker("w.js");\n`);
  assertFails(push(), /one-worker/);
});

test("detects a copied block", () => {
  write("src/modules/a/domain.ts", clean["src/modules/a/domain.ts"] + block("first"));
  write("src/modules/b/use-cases.ts", clean["src/modules/b/use-cases.ts"] + block("first"));
  assertFails(push(), /clone|dup/i);
});

test("detects dead code", () => {
  write("src/common/unused.ts", "export const nobody = 1;\n");
  assertFails(push(), /unused\.ts/);
});

test("checks before a push, and only then", () => {
  write("src/common/unused.ts", "export const nobody = 1;\n");
  for (const command of ["git push -u origin x", "npm test && git push", `git -C "a b" push`, "git -c k=v --no-pager push", "& 'git' push", `"git" push`, `& "C:\\Program Files\\Git\\cmd\\git.exe" push`]) {
    assertFails(push(command), /unused/);
    assertFails(push(command, "PowerShell"), /unused/);
  }
  for (const command of ["git status", "git stash push", "git log --grep push", "npm run push", `git commit -m "push"`, `& "git" status`]) {
    assertPasses(push(command));
  }
});

test("on stop, checks only when src/ has changes, and never twice", () => {
  const git = (...args) => assert.equal(spawnSync("git", args, { cwd: root }).status, 0);
  write("src/common/unused.ts", "export const nobody = 1;\n");
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
  write("notes.md", "change outside src\n");
  assertPasses(stop());

  write("src/shared/s.ts", `${clean["src/shared/s.ts"]}// changed\n`);
  assertFails(stop(), /unused/);
  assertFails(stop({ hook_event_name: "SubagentStop" }), /unused/);
  assertPasses(stop({ stop_hook_active: true }));
  assertPasses(stop({ hook_event_name: "SubagentStop", agent_type: "reviewer" }));
  assertPasses(stop({ hook_event_name: "SubagentStop", agent_type: "planner" }));
});
