#!/usr/bin/env node
/**
 * Preflight for the tutorials in this repo.
 *
 *   node scripts/check-tutorial.mjs             # every tutorial
 *   node scripts/check-tutorial.mjs oidc-and-sts
 *
 * Static checks need nothing. Browser checks need Playwright, which is already
 * on this machine. If Playwright is missing, the browser checks are skipped and
 * the script says so rather than failing.
 *
 * Exit code 0 means every check passed. Exit code 1 means at least one FAIL.
 */
import { createServer } from "node:http";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, extname, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8911;

let fails = 0, warns = 0, passes = 0;
const pass = (m) => { passes++; console.log("  \x1b[32mPASS\x1b[0m " + m); };
const warn = (m) => { warns++; console.log("  \x1b[33mWARN\x1b[0m " + m); };
const fail = (m) => { fails++; console.log("  \x1b[31mFAIL\x1b[0m " + m); };
const head = (m) => console.log("\n\x1b[1m" + m + "\x1b[0m");

/* ── which tutorials ──────────────────────────────────────────────── */
const only = process.argv[2];
const slugs = readdirSync(join(ROOT, "tutorials"))
  .filter((d) => statSync(join(ROOT, "tutorials", d)).isDirectory())
  .filter((d) => !d.startsWith("_"))
  .filter((d) => !only || d === only)
  .sort();

if (!slugs.length) { console.error("no tutorial matched " + only); process.exit(1); }

/* ── 1. the data file ─────────────────────────────────────────────── */
head("Data file");
let registered = [];
try {
  // Use Ruby's YAML, because that is what Jekyll itself will use.
  const out = execFileSync("ruby", ["-ryaml", "-e",
    'YAML.load_file("_data/tutorials.yml", permitted_classes: [Date]).each { |t| puts "#{t["published"]}\t#{t["slug"]}" }'
  ], { cwd: ROOT, encoding: "utf8" });
  registered = out.trim().split("\n").map((l) => { const [d, s] = l.split("\t"); return { date: d, slug: s }; });
  pass(`_data/tutorials.yml parses, ${registered.length} entries`);

  const dates = registered.map((r) => r.date);
  const dupes = dates.filter((d, i) => dates.indexOf(d) !== i);
  if (dupes.length) fail(`duplicate published dates: ${[...new Set(dupes)].join(", ")} — card order is then undefined`);
  else pass("every published date is unique");

  for (const r of registered) {
    if (!existsSync(join(ROOT, "tutorials", r.slug, "index.html")))
      fail(`${r.slug} is registered but tutorials/${r.slug}/index.html is missing`);
  }
} catch (e) {
  fail("_data/tutorials.yml did not parse: " + String(e.message).split("\n")[0]);
}

/* ── 2. static checks per file ────────────────────────────────────── */
/* This repository is public, so the patterns live here only while they are
   generic. Anything that names real infrastructure would itself be the leak.
   Private patterns go in scripts/leak-patterns.local.json, which is ignored by
   git. See scripts/leak-patterns.example.json. */
const LEAKS = [
  [/\/Users\/[a-z0-9._-]+/gi, "machine-specific path", null],
  [/\.ts\.net\b/gi, "tailnet hostname", null],
  // RFC 2606 reserved names plus the repo's own placeholder orgs are fine.
  [/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "email address", /@[^@\s]*\b(example|acme|invalid|localhost|test)\b|@2x|@media|@import|@keyframes/i],
  [/\b(AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g, "credential", null],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, "private key", null],
];

try {
  const extra = JSON.parse(readFileSync(join(ROOT, "scripts/leak-patterns.local.json"), "utf8"));
  for (const e of extra.patterns || []) LEAKS.push([new RegExp(e.pattern, e.flags || "gi"), e.label, e.allow ? new RegExp(e.allow, "i") : null]);
} catch { /* no local pattern file, which is fine */ }

head("Static checks");
for (const slug of slugs) {
  const file = join(ROOT, "tutorials", slug, "index.html");
  if (!existsSync(file)) { fail(`${slug}: no index.html`); continue; }
  const src = readFileSync(file, "utf8");
  const css = (src.split("</style>")[0] || "").split("<style>")[1] || "";
  const say = (ok, msg) => (ok ? pass : fail)(`${slug}: ${msg}`);

  say(/<title>[^<]+<\/title>/.test(src), "has a <title>");
  say(/\n\s*a\s*\{/.test(css), "defines a global link rule (else links fall back to browser blue)");
  say(/data-theme=["'](light|dark)["']\s*\]/.test(css), "defines a theme override block");
  say(/id="theme-toggle"/.test(src), "has a theme toggle");
  say(src.split("</head>")[0].includes("kb-theme"), "sets the theme before first paint");
  // Advisory, not a break: an older page without it still works.
  (/prefers-reduced-motion/.test(css) ? pass : warn)(`${slug}: respects prefers-reduced-motion`);

  for (const [re, label, allow] of LEAKS) {
    const hits = (src.match(re) || []).filter((h) => !(allow && allow.test(h)));
    if (hits.length) fail(`${slug}: ${label} in a public repo — ${[...new Set(hits)].slice(0, 3).join(", ")}`);
  }
}

/* ── 3. browser checks ────────────────────────────────────────────── */
let chromium = null;
try { ({ chromium } = await import("playwright")); }
catch { head("Browser checks"); warn("Playwright not installed — skipped. npm i -D playwright"); }

if (chromium) {
  const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
    ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
    ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2" };

  const server = createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p.endsWith("/")) p += "index.html";
    const f = join(ROOT, p);
    if (!f.startsWith(ROOT) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream" });
    res.end(readFileSync(f));
  });
  await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

  /* Prefer Playwright's own build. Fall back to the system Chrome, so the
     script works without `npx playwright install`. */
  let browser = null;
  for (const opts of [{}, { channel: "chrome" }]) {
    try { browser = await chromium.launch(opts); break; } catch (e) { /* try the next */ }
  }
  if (!browser) {
    warn("no browser available — run `npx playwright install chromium`. Browser checks skipped.");
    server.close();
    console.log(`\n\x1b[1m${passes} passed, ${warns} warned, ${fails} failed\x1b[0m`);
    process.exit(fails ? 1 : 0);
  }
  for (const slug of slugs) {
    head(`Browser: ${slug}`);
    for (const theme of ["dark", "light"]) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx.addInitScript(`try { localStorage.setItem("kb-theme", ${JSON.stringify(theme)}); } catch (e) {}`);
      const page = await ctx.newPage();
      const errors = [];
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("pageerror", (e) => errors.push(String(e.message)));

      await page.goto(`http://127.0.0.1:${PORT}/tutorials/${slug}/`, { waitUntil: "load" });
      await page.waitForTimeout(600); // let any async boot settle

      const applied = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
      (applied === theme ? pass : fail)(`${theme}: data-theme applied (got ${applied})`);

      if (errors.length) fail(`${theme}: ${errors.length} console error(s) — ${errors[0].slice(0, 110)}`);
      else pass(`${theme}: no console errors`);

      /* contrast of the real, rendered text */
      const contrast = await page.evaluate(() => {
        const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
        const parse = (s) => (s.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
        const L = (rgb) => 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
        const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        function bgOf(el) {
          let n = el;
          while (n && n !== document.documentElement) {
            const c = getComputedStyle(n).backgroundColor;
            const v = parse(c);
            if (c && !c.includes("rgba(0, 0, 0, 0)") && v.length === 3) return v;
            n = n.parentElement;
          }
          return parse(getComputedStyle(document.body).backgroundColor);
        }
        const out = [];
        const probe = (sel, label) => {
          const el = document.querySelector(sel);
          if (!el) return;
          out.push({ label, r: ratio(parse(getComputedStyle(el).color), bgOf(el)) });
        };
        probe("p", "body text");
        probe("section a, .guide a, article a", "link");
        probe(".lede, .tagline", "lede");
        return out;
      });
      for (const c of contrast) {
        if (c.r >= 4.5) pass(`${theme}: ${c.label} contrast ${c.r.toFixed(2)}:1`);
        else if (c.r >= 3) warn(`${theme}: ${c.label} contrast ${c.r.toFixed(2)}:1 — below 4.5`);
        else fail(`${theme}: ${c.label} contrast ${c.r.toFixed(2)}:1 — unreadable`);
      }

      /* horizontal overflow at phone width */
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      (over <= 1 ? pass : fail)(`${theme}: no horizontal scroll at 390px (overflow ${over}px)`);

      await ctx.close();
    }

    /* the toggle actually flips and persists */
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/tutorials/${slug}/`, { waitUntil: "load" });
    await page.waitForTimeout(400);
    const before = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
    await page.click("#theme-toggle");
    await page.waitForTimeout(150);
    const after = await page.evaluate(() => ({
      theme: document.documentElement.getAttribute("data-theme"),
      stored: (() => { try { return localStorage.getItem("kb-theme"); } catch (e) { return null; } })()
    }));
    (after.theme !== before && after.stored === after.theme ? pass : fail)(
      `toggle flips ${before} to ${after.theme} and stores it`);
    await ctx.close();
  }
  await browser.close();
  server.close();
}

/* ── summary ──────────────────────────────────────────────────────── */
console.log(`\n\x1b[1m${passes} passed, ${warns} warned, ${fails} failed\x1b[0m`);
process.exit(fails ? 1 : 0);
