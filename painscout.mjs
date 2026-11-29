#!/usr/bin/env node
// painscout: pull what users complain about for a software product from public sources.
// Hacker News comments (Algolia HN Search API) and GitHub issues (REST search API).
// Every item carries its source URL. Author names are never read or printed.
// Usage: node painscout.mjs "Product name" [--repo owner/name] [--max 30] [--format json|md]

import { fileURLToPath } from "node:url";

const UA = "painscout/0.1 (public feedback research)";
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

async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
  return r.json();
}

export async function hackerNews(name, { max = 30 } = {}) {
  const nameRe = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const seen = new Map();
  for (const w of WORDS) {
    const u = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(`"${name}" ${w}`)}&tags=comment&hitsPerPage=50`;
    const j = await getJson(u);
    for (const h of j.hits || []) {
      if (seen.has(h.objectID)) continue;
      const text = stripHtml(h.comment_text).trim();
      if (text.length < 180 || text.length > 4000 || !nameRe.test(text)) continue;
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

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const flag = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const name = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
  if (!name) {
    console.error('Usage: node painscout.mjs "Product name" [--repo owner/name] [--max 30] [--format json|md] [--token <github token>]');
    process.exit(2);
  }
  const max = Number(flag("--max", 30));
  const repo = flag("--repo", "");
  const items = [...(await hackerNews(name, { max })), ...(repo ? await githubIssues(repo, { max, token: flag("--token", "") }) : [])];
  console.log(flag("--format", "json") === "md" ? toMarkdown(name, items) : JSON.stringify(items, null, 2));
}
