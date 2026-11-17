#!/usr/bin/env node
/**
 * Whole-site SEO/AEO crawl of the LIVE site, after the release is deployed
 * (Little Fight Premium & AEO Standard, Part 4; handoff §4.2).
 *
 * Runs the pinned @nurkamol/seo-audit CLI — zero dependencies, no install
 * scripts, MIT, published from github.com/nurkamol/seo-audit by GitHub Actions
 * with npm provenance — against the production URL, keeps its JSON report in
 * the repository's release evidence registry (.lifi/quality.yml →
 * evidence.release_dossiers), fails on any error-level finding and prints the
 * warnings so they can become tickets.
 *
 * Read-only: it fetches public pages. It does not pass --hosts (certificate
 * transparency lookups), --psi (Google API) or --search-console.
 *
 *   LIVE_URL           site to crawl (default https://littlefightnyc.com)
 *   RELEASE_ID         evidence folder name (default site-<date>-<revision>)
 *   EXPECTED_REVISION  revision the release.json should carry (default git HEAD)
 *   SEO_AUDIT_LIMIT    page cap (default 500, enough for the whole sitemap)
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SEO_AUDIT_PACKAGE = "@nurkamol/seo-audit@1.42.1";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const baseUrl = (process.env.LIVE_URL || "https://littlefightnyc.com").replace(/\/$/, "");
const limit = Number(process.env.SEO_AUDIT_LIMIT || 500);

function gitHead() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

if (!Number.isInteger(limit) || limit < 1) {
  console.error(`FAIL seo-audit — SEO_AUDIT_LIMIT must be a positive integer, got ${process.env.SEO_AUDIT_LIMIT}`);
  process.exit(2);
}

const date = new Date().toISOString().slice(0, 10);
const revision = (process.env.EXPECTED_REVISION?.trim() || gitHead()).slice(0, 12) || "unknown";
const releaseId = process.env.RELEASE_ID?.trim() || `site-${date}-${revision}`;
if (!/^[\w.-]+$/.test(releaseId)) {
  console.error(`FAIL seo-audit — RELEASE_ID may only contain letters, digits, ".", "_" and "-": ${releaseId}`);
  process.exit(2);
}
const evidenceDir = path.join(repoRoot, ".lifi", "evidence", "releases", releaseId);
const reportPath = path.join(evidenceDir, `seo-audit-${date}.json`);
mkdirSync(evidenceDir, { recursive: true });

console.log(`› npx ${SEO_AUDIT_PACKAGE} ${baseUrl} --limit ${limit} --json ${path.relative(repoRoot, reportPath)}`);
// --fail-on never: this script decides pass/fail from the JSON, so a crash
// (no report) and an error finding are told apart.
const run = spawnSync("npx", ["--yes", SEO_AUDIT_PACKAGE, baseUrl, "--limit", String(limit), "--json", reportPath, "--fail-on", "never", "--quiet"], {
  cwd: evidenceDir,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
});

let report;
try {
  report = JSON.parse(readFileSync(reportPath, "utf8"));
} catch {
  console.error(`FAIL seo-audit — no readable report was produced (exit ${run.status}).`);
  if (run.stderr?.trim()) console.error(run.stderr.trim());
  process.exit(1);
}

const findings = Array.isArray(report.findings) ? report.findings : [];
const errors = findings.filter((f) => f.level === "error");
const warnings = findings.filter((f) => f.level === "warn");
const info = findings.filter((f) => f.level === "info");
const pages = report.meta?.pages ?? "?";
const scoreLine = report.score ? `${report.score.score}/100 (${report.score.grade})` : "unscored";

console.log(`seo-audit (${SEO_AUDIT_PACKAGE}, report format v${report.version ?? "?"}) — ${report.meta?.origin ?? baseUrl}: ${scoreLine}, ${pages} pages, ${errors.length} error(s), ${warnings.length} warning(s), ${info.length} info.`);
console.log(`Report: ${path.relative(repoRoot, reportPath)}`);

if (warnings.length) {
  console.log(`\nWarnings (open a ticket for each; they do not fail the release):`);
  for (const w of warnings) console.log(`  WARN ${w.id} — ${w.title}${w.url ? ` (${w.url})` : ""}${w.detail ? `\n       ${w.detail}` : ""}`);
}

if (errors.length) {
  console.error(`\nFAIL seo-audit — ${errors.length} error-level finding(s):`);
  for (const e of errors) console.error(`  ERROR ${e.id} — ${e.title}${e.url ? ` (${e.url})` : ""}${e.detail ? `\n        ${e.detail}` : ""}`);
  process.exit(1);
}

console.log(`\nPASS seo-audit — no error-level findings on ${baseUrl}.`);
