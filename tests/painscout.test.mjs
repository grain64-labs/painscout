// Tests for the painscout CLI. No network: fetch is stubbed.
// Run: node --test tests/painscout.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hackerNews, nameMatcher } from "../painscout.mjs";

const CLI = fileURLToPath(new URL("../painscout.mjs", import.meta.url));
const pad = " This part of the comment only makes it long enough to pass the minimum length filter of the tool.".repeat(2);
const hits = [
  { objectID: "1", story_id: 1, created_at: "2026-01-01T00:00:00Z", comment_text: "I remember some frustrating linear algebra and calculus courses." + pad },
  { objectID: "2", story_id: 2, created_at: "2026-01-02T00:00:00Z", comment_text: "We moved to Linear and I still wish its issue export was less limited." + pad },
  { objectID: "3", story_id: 3, created_at: "2026-01-03T00:00:00Z", comment_text: "Linear is fast but I miss custom fields on issues." + pad },
];
const stub = `globalThis.fetch = async () => ({ ok: true, json: async () => (${JSON.stringify({ hits })}) });`;
const cli = (...args) => spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(stub)}`, CLI, ...args], { encoding: "utf8", timeout: 60000 });

test("a product named like an ordinary word does not return the ordinary word", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ hits }) });
  try {
    const urls = (await hackerNews("Linear", { max: 10 })).map((i) => i.url);
    assert.ok(!urls.includes("https://news.ycombinator.com/item?id=1"), "the linear algebra comment came back");
    assert.equal(urls.length, 2);
  } finally { globalThis.fetch = real; }
});

for (const bad of [["--max", "abc"], ["--max", "-1"], ["--format", "xml"]]) {
  test(`${bad.join(" ")} is refused with a message, not silently accepted`, () => {
    const r = cli("Linear", ...bad);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, new RegExp(bad[0]));
  });
}

for (const bad of [["--max", "0"], ["--max"], ["--repo", "grafana"], ["--context", ","], ["--limit", "5"], ["Pro"]]) {
  test(`${bad.join(" ")} is refused`, () => {
    const r = cli("Linear", ...bad);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /^painscout: /);
  });
}

test("the name matches as a whole word; a capitalised name needs its capital", () => {
  for (const [name, text] of [["Linear", "We use Linear."], ["GitHub", "Github is down"], ["zendesk", "Zendesk again"], ["Azure DevOps", "our Azure Devops boards"], ["C++", "C++ builds"]]) {
    assert.ok(nameMatcher(name).test(text), `${name} in ${text}`);
  }
  for (const [name, text] of [["Linear", "linear algebra"], ["Linear", "NonLinear and Linearity"], ["Slack", "some slack"], ["jira", "jirafe"]]) {
    assert.ok(!nameMatcher(name).test(text), `${name} in ${text}`);
  }
});

test("--context keeps only comments with one of the words, plural included", () => {
  const urls = (...words) => JSON.parse(cli("Linear", "--context", words.join(",")).stdout).map((i) => i.url.split("=")[1]);
  assert.deepEqual(urls("export"), ["2"]);
  assert.deepEqual(urls("ISSUE", "ticket"), ["2", "3"]);
  assert.deepEqual(urls("field"), ["3"]);
});

test("a failing --repo call keeps the Hacker News results and exits non-zero", () => {
  const down = `globalThis.fetch = async (u) => String(u).includes("api.github.com") ? { ok: false, status: 403 } : { ok: true, json: async () => (${JSON.stringify({ hits })}) };`;
  const r = spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(down)}`, CLI, "Linear", "--repo", "a/b"], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).length, 2);
  assert.match(r.stderr, /GitHub issues failed: 403/);
});

test("the command runs when started through a symlink, as an installed bin is", () => {
  const dir = mkdtempSync(join(tmpdir(), "painscout-"));
  try {
    symlinkSync(CLI, join(dir, "painscout"));
    const r = spawnSync(process.execPath, [join(dir, "painscout"), "--help"], { encoding: "utf8" });
    assert.match(r.stdout, /^Usage: /);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
