#!/usr/bin/env node
// painscout: pull what users complain about for a software product from public sources.
// Hacker News comments (Algolia HN Search API) and GitHub issues (REST search API).
// Every item carries its source URL and no author field.
// Usage: node painscout.mjs "Product name" [--context issue,ticket] [--repo owner/name] [--max 30] [--format json|md]

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const UA = "painscout/0.2 (public feedback research)";
const USAGE = 'Usage: node painscout.mjs "Product name" [--context word,word] [--repo owner/name] [--max 30] [--format json|md] [--token <github token>]';
const WORDS = ["frustrating", "annoying", "wish", "missing", "switched", "limitation", "painful", "alternative", "lacks", "slow", "expensive", "unusable"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (s, n) => (String(s || "").length > n ? String(s).slice(0, n) : String(s || ""));

export function stripHtml(s) {
  return String(s || "")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>[^<]*<\/a>/gi, "$1")
    .replace(/<p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x2F;/g, "/")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wholeWord = (body, flags = "u") => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${body})(?![\\p{L}\\p{N}_])`, flags);

// Whole word only. A name typed with a capital ("Linear") must be capitalised in the comment too, so the
// ordinary word ("linear algebra") does not count; the other letters match in any case ("Github", "JIRA").
export function nameMatcher(name) {
  const words = name.trim().split(/\s+/);
  const capital = words[0][0] !== words[0][0].toLowerCase();
  const letter = (c, i) => {
    const lo = c.toLowerCase(), up = c.toUpperCase();
    if (lo === up || (capital && i === 0)) return escapeRe(c);
    return `[${lo}${up}]`;
  };
  let i = 0;
  return wholeWord(words.map((w) => [...w].map((c) => letter(c, i++)).join("")).join("\\s+"));
}

async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
  return r.json();
}

export async function hackerNews(name, { max = 30, context = [] } = {}) {
  const nameRe = nameMatcher(name);
  // At least one context word, any case, singular or plural.
  const contextRe = context.length ? wholeWord(`(?:${context.map(escapeRe).join("|")})(?:s|es)?`, "iu") : null;
  const seen = new Map();
  for (const w of WORDS) {
    const u = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(`"${name}" ${w}`)}&tags=comment&hitsPerPage=50`;
    const j = await getJson(u);
    for (const h of j.hits || []) {
      if (seen.has(h.objectID)) continue;
      const text = stripHtml(h.comment_text).trim();
      if (text.length < 180 || text.length > 4000 || !nameRe.test(text)) continue;
      if (contextRe && !contextRe.test(text)) continue;
      seen.set(h.objectID, { source: "hackernews", url: `https://news.ycombinator.com/item?id=${h.objectID}`, date: h.created_at, thread: h.story_id || h.objectID, text });
    }
    await sleep(150);
    if (seen.size >= max * 2) break;
  }
  const perThread = new Map();
  const out = [];
  for (const d of seen.values()) {
    const n = perThread.get(d.thread) || 0;
    if (n >= 3) continue; // one thread cannot dominate
    perThread.set(d.thread, n + 1);
    const { thread, ...rest } = d;
    out.push(rest);
  }
  return out.slice(0, max);
}

export async function githubIssues(repo, { max = 30, token = "" } = {}) {
  const headers = { accept: "application/vnd.github+json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const out = new Map();
  for (const q of [`repo:${repo} is:issue comments:>=3`, `repo:${repo} is:issue reactions:>=5`]) {
    const j = await getJson(`https://api.github.com/search/issues?q=${encodeURIComponent(q)}&sort=comments&order=desc&per_page=50`, headers);
    for (const i of j.items || []) {
      if (i.pull_request || !i.body || i.body.length < 150 || /\[bot\]$/.test(i.user?.login || "")) continue;
      out.set(i.html_url, { source: "github", url: i.html_url, date: i.created_at, text: `${i.title}\n\n${clip(i.body, 1500)}`, weight: (i.comments || 0) + 2 * (i.reactions?.total_count || 0) });
    }
    await sleep(7000);
  }
  return [...out.values()].sort((a, b) => b.weight - a.weight).slice(0, max).map(({ weight, ...d }) => d);
}

export function toMarkdown(name, items) {
  const lines = [`# What users say about ${name}`, ""];
  for (const i of items) {
    const q = clip(i.text.replace(/\s+/g, " "), 280);
    lines.push(`- ${q}${q.length >= 280 ? "…" : ""} ([${i.source}](${i.url}), ${String(i.date).slice(0, 10)})`);
  }
  return lines.join("\n") + "\n";
}

// Every option is checked: a typo must never look like "nobody complains".
export function parseArgs(argv) {
  const opts = { name: "", max: 30, format: "json", repo: "", token: "", context: [] };
  const names = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("-")) { names.push(a); continue; }
    if (!["--max", "--format", "--repo", "--token", "--context"].includes(a)) throw new Error(`unknown option ${a}`);
    const v = argv[++i];
    if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
    if (a === "--max") {
      if (!/^[1-9]\d*$/.test(v)) throw new Error(`--max must be a whole number of 1 or more, not "${v}"`);
      opts.max = Number(v);
    } else if (a === "--format") {
      if (v !== "json" && v !== "md") throw new Error(`--format must be json or md, not "${v}"`);
      opts.format = v;
    } else if (a === "--repo") {
      if (!/^[\w.-]+\/[\w.-]+$/.test(v)) throw new Error(`--repo must be owner/name, not "${v}"`);
      opts.repo = v;
    } else if (a === "--context") {
      opts.context = v.split(",").map((w) => w.trim()).filter(Boolean);
      if (!opts.context.length) throw new Error("--context needs at least one word");
    } else opts.token = v;
  }
  if (names.length > 1) throw new Error(`one product name expected, got ${names.length}: put a name with spaces in quotes`);
  opts.name = (names[0] || "").trim();
  if (!opts.name) throw new Error("a product name is needed");
  return opts;
}

async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) return console.log(USAGE);
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`painscout: ${e.message}\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  const { name, max, format, repo, token, context } = opts;
  const sources = [["Hacker News", () => hackerNews(name, { max, context })]];
  if (repo) sources.push(["GitHub issues", () => githubIssues(repo, { max, token })]);
  const items = [];
  let failed = 0;
  // One source failing keeps what the other found; the exit code still says the run was incomplete.
  for (const [label, read] of sources) {
    try {
      items.push(...(await read()));
    } catch (e) {
      failed++;
      process.exitCode = 1;
      console.error(`painscout: ${label} failed: ${e.message}`);
    }
  }
  if (failed === sources.length) return;
  if (!items.length) console.error("painscout: nothing matched. Try the name in lowercase (matches any case) or fewer --context words.");
  console.log(format === "md" ? toMarkdown(name, items) : JSON.stringify(items, null, 2));
}

// realpath: `npx painscout` and `npm link` start this file through a symlink.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) await main(process.argv.slice(2));
