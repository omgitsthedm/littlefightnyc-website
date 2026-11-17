import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadSite,
  mediaMatches,
  parseCss,
  parseTransition,
  RUBRIC,
  runChecks,
  score,
  selectorPresent,
  THRESHOLD,
  toPx,
} from "./audit-premium.mjs";

const script = fileURLToPath(new URL("./audit-premium.mjs", import.meta.url));

// Lengths resolve at 1440×900 with a 16px root.
assert.equal(toPx("clamp(56px, 9vw, 124px)"), 124);
assert.equal(toPx("clamp(45px,5.6vw,76px)"), 76);
assert.equal(toPx("clamp(1rem, 0.5rem + 1vw, 2rem)"), 22.4);
assert.equal(toPx("min(10vw, 200px)"), 144);
assert.equal(toPx("calc(2rem + 4px)"), 36);
assert.equal(toPx("var(--display)", new Map([["--display", "clamp(3rem, 8vw, 10rem)"]])), 115.2);
assert.equal(toPx("var(--missing, 18px)"), 18);
assert.equal(toPx("inherit"), null);
assert.equal(toPx("var(--missing)"), null);

assert.equal(mediaMatches("@media (max-width: 760px)"), false);
assert.equal(mediaMatches("@media (min-width: 1024px)"), true);
assert.equal(mediaMatches("@media (width >= 1500px)"), false);
assert.equal(mediaMatches("@media print"), false);
assert.equal(mediaMatches("@media (prefers-reduced-motion: reduce)"), false);
assert.equal(mediaMatches("@media (max-width: 600px), (min-width: 1200px)"), true);

const parsed = parseCss(".a{color:red}\n@media (max-width:600px){.b{font-size:2rem}}\n.c{&:hover{opacity:.5}}", "x.css");
assert.deepEqual(parsed.rules.map((r) => r.selector), [".a", ".b", ".c:hover"]);
assert.deepEqual(parsed.rules[1].context, ["@media (max-width:600px)"]);
assert.equal(parsed.rules[1].line, 2);
assert.equal(parsed.rules[2].decls[0].prop, "opacity");

const index = { tags: new Set(["main", "h1"]), classes: new Set(["hero"]), ids: new Set(), attrs: new Set(["class"]) };
assert.equal(selectorPresent(".hero h1", index), true);
assert.equal(selectorPresent(".work-opening h1", index), false, "an ancestor class missing from the page does not match");
assert.equal(selectorPresent("::selection", index), true);

assert.deepEqual(parseTransition(".2s ease").map((s) => [s.prop, s.explicitProp, s.timing]), [["all", false, "ease"]]);
assert.deepEqual(parseTransition("transform .3s cubic-bezier(.2,.7,.2,1), opacity .2s").map((s) => [s.prop, s.timing]), [["transform", "cubic-bezier(.2,.7,.2,1)"], ["opacity", null]]);

// Every category keeps its rubric weight; heuristic + manual points add up.
assert.deepEqual(RUBRIC.map((c) => c.weight), [25, 25, 20, 15, 15]);
for (const cat of RUBRIC) {
  assert.equal(cat.checks.reduce((s, c) => s + c[2], 0) + cat.manual[1], cat.weight, `${cat.label} points add up to its weight`);
}

const GOOD_CSS = `
:root{--display:clamp(64px,12vw,176px)}
body{font:400 16px/1.5 "Atkinson Hyperlegible Next",sans-serif}
::selection{background:#ff7839;color:#160c07}
.hero h1{font-size:var(--display);letter-spacing:-.03em}
.meta{font-family:"JetBrains Mono",monospace}
.row{display:grid;grid-template-columns:2fr 1fr}
a{transition:transform .25s cubic-bezier(.2,.7,.2,1)}
a:hover,a:focus-visible{transform:translateY(-1px)}
@media (prefers-reduced-motion:reduce){a{transition:none}}
`;
const GOOD_HTML = `<!doctype html><html><head><title>Good</title><link rel="stylesheet" href="/site.css"></head>
<body><main><section class="hero"><h1>Specific headline</h1><p class="meta">Updated 2026-11-17</p></section>
<div class="row"><a href="/a/">One</a><a href="/b/">Two</a></div></main></body></html>`;

const BAD_CSS = `
body{font-family:Inter,sans-serif;font-size:18px;text-align:center}
h1{font-size:48px}
.cards{display:grid;grid-template-columns:repeat(3,1fr)}
.blob{background:radial-gradient(#f0f,#0ff);filter:blur(60px)}
.glass{backdrop-filter:blur(12px)}
a{transition:all .3s ease}
a:hover{color:red}
`;
const BAD_HTML = `<!doctype html><html><head><title>Bad</title><link rel="stylesheet" href="/site.css"></head>
<body><main><h1>Welcome</h1><div class="blob"></div><nav class="glass"><a href="/">Home</a></nav>
<div class="cards"><div class="card"><h3>A</h3><p>Seamless.</p></div><div class="card"><h3>B</h3><p>x</p></div><div class="card"><h3>C</h3><p>y</p></div></div>
<p>🚀 Launch</p></main></body></html>`;

function fixture(css, html, extra = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "audit-premium-"));
  writeFileSync(path.join(dir, "site.css"), css);
  writeFileSync(path.join(dir, "index.html"), html);
  for (const [route, body] of Object.entries(extra)) {
    mkdirSync(path.join(dir, route), { recursive: true });
    writeFileSync(path.join(dir, route, "index.html"), body);
  }
  return dir;
}

const good = fixture(GOOD_CSS, GOOD_HTML, { hidden: GOOD_HTML.replace("<title>", '<meta name="robots" content="noindex"><title>') });
const bad = fixture(BAD_CSS, BAD_HTML);
try {
  const goodSite = await loadSite(good);
  assert.equal(goodSite.pages.length, 1, "noindex pages are exempt");
  const goodScore = score(runChecks(goodSite));
  assert.equal(goodScore.earned, goodScore.heuristic, "a page meeting every heuristic earns every heuristic point");
  assert.equal(goodScore.total, 10);
  assert.equal(goodScore.heuristic + goodScore.manual, 100);
  assert.equal(goodScore.ceiling - goodScore.floor, goodScore.manual / 10, "manual points are reported as a range, not scored");

  const badResults = runChecks(await loadSite(bad));
  for (const id of ["scale", "tracking", "mono", "inter", "cards", "centred", "blobs", "transitionAll", "easing", "glass", "selection", "banlist", "emoji"]) {
    assert.equal(badResults[id].earned, 0, `${id} fails on the bad fixture`);
  }
  assert.ok(badResults.hoverFocus.earned < 0.5);
  assert.match(badResults.scale.evidence[0], /2\.7:1 — display 48\.0px \(h1 \S*site\.css:3:4\) vs body 18\.0px \(body \S*site\.css:2:35\)/, "deductions name file, line and column of the declaration");
  assert.ok(score(badResults).total < THRESHOLD);

  // CLI: same shape as the neighbouring budget audits.
  const pass = spawnSync(process.execPath, [script, "--dist", good], { encoding: "utf8" });
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stdout, /PASS premium — heuristic score 10\.0/);
  assert.match(pass.stdout, /NEEDS MANUAL REVIEW/);
  const fail = spawnSync(process.execPath, [script, "--dist", bad], { encoding: "utf8" });
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /FAIL premium — heuristic score \d\.\d is below 8\.0/);
  const empty = spawnSync(process.execPath, [script, "--dist", path.join(bad, "nope")], { encoding: "utf8" });
  assert.equal(empty.status, 1, "no build is a failure, not a silent 10");
} finally {
  rmSync(good, { recursive: true, force: true });
  rmSync(bad, { recursive: true, force: true });
}

console.log("audit-premium scoring tests passed.");
