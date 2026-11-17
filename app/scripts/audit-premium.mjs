#!/usr/bin/env node
/**
 * The taste gate (Little Fight Premium & AEO Standard, Part 3, rule 15).
 *
 * Scores the BUILT site on the five rubric categories — Typography 25,
 * Composition 25, Motion 20, Color 15, Details 15 — and fails below 8.0/10.
 *
 * What this is and is not. Each category mixes things a script can measure
 * (a type-scale ratio, a missing reduced-motion block, "seamless" in body copy)
 * with things only a person can judge (optical alignment, whether a palette has
 * a point of view). The measurable part is scored here, with the file, line and
 * column behind every deduction. The rest is printed as "needs manual review"
 * and is NOT counted — not as a pass, not as a fail. The gated score is the
 * heuristic points earned over the heuristic points available, scaled to 10,
 * and the output says what share of the rubric that covers.
 *
 * Scope: every indexable dist/**\/index.html (noindex pages are exempt, as in
 * the title and description budgets), the stylesheets those pages link, any
 * inline <style>, and @import chains. Stylesheets injected at runtime by
 * JavaScript, and classes added at runtime, are not seen.
 *
 * Lengths are resolved at a 1440×900 viewport with a 16px root: clamp(), min(),
 * max(), calc() and var() are evaluated; @media queries are matched against
 * that viewport; em is treated as relative to the root (approximate).
 */
import { existsSync, readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const THRESHOLD = 8.0;
export const VIEWPORT = { w: 1440, h: 900 };
const ROOT_PX = 16;

/* ------------------------------------------------------------------ CSS */

/** Replace comments with spaces (newlines kept) so offsets still map to lines. */
function blankComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}

function lineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return (offset) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return { line: lo + 1, col: offset - starts[lo] + 1 };
  };
}

/** Split on a separator at paren/bracket depth 0, outside strings. */
export function splitTop(value, sep = ",") {
  const out = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) { if (c === quote && value[i - 1] !== "\\") quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && (sep === " " ? /\s/.test(c) : c === sep)) {
      out.push(value.slice(start, i));
      start = i + 1;
    }
  }
  out.push(value.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * A small, forgiving CSS reader. Returns style rules (with nesting resolved),
 * keyframes and @import targets. Each rule keeps the at-rule preludes it sits
 * inside, and each declaration keeps its line and column.
 */
export function parseCss(source, file = "inline", baseOffset = 0, baseText = null) {
  const text = blankComments(source);
  const locate = lineIndex(baseText ?? source);
  const at = (i) => ({ file, ...locate(baseOffset + i) });
  const rules = [];
  const keyframes = [];
  const imports = [];
  const stack = [{ prelude: "", decls: [], parent: null, start: 0 }];
  let buf = "", bufStart = 0, depth = 0, quote = null;

  const flushDecl = (end) => {
    const raw = buf.trim();
    const offset = bufStart + (buf.length - buf.trimStart().length);
    buf = "";
    if (!raw) return;
    if (raw.startsWith("@import")) {
      const m = raw.match(/@import\s+(?:url\()?\s*["']?([^"')\s]+)["']?\s*\)?\s*([^;]*)/i);
      if (m) imports.push({ href: m[1], media: m[2].trim(), ...at(offset) });
      return;
    }
    const colon = raw.indexOf(":");
    if (colon < 1) return;
    let value = raw.slice(colon + 1).trim();
    const important = /!\s*important\s*$/i.test(value);
    if (important) value = value.replace(/!\s*important\s*$/i, "").trim();
    stack[stack.length - 1].decls.push({ prop: raw.slice(0, colon).trim().toLowerCase(), value, important, ...at(offset) });
    void end;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { buf += c; if (c === quote && text[i - 1] !== "\\") quote = null; continue; }
    if (c === '"' || c === "'") { if (!buf) bufStart = i; buf += c; quote = c; continue; }
    if (c === "(") depth++;
    if (c === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && c === ";") { flushDecl(i); continue; }
    if (depth === 0 && c === "{") {
      const prelude = buf.trim();
      const offset = bufStart + (buf.length - buf.trimStart().length);
      buf = "";
      stack.push({ prelude, decls: [], parent: stack[stack.length - 1], start: offset });
      continue;
    }
    if (depth === 0 && c === "}") {
      flushDecl(i);
      const node = stack.pop();
      if (!node || stack.length === 0) { stack.push({ prelude: "", decls: [], parent: null, start: 0 }); continue; }
      finish(node);
      continue;
    }
    if (!buf) bufStart = i;
    buf += c;
  }

  function contextOf(node) {
    const ctx = [];
    for (let p = node.parent; p; p = p.parent) if (p.prelude.startsWith("@")) ctx.unshift(p.prelude);
    return ctx;
  }

  function selectorOf(node) {
    if (node.prelude.startsWith("@")) return null;
    let parent = node.parent;
    while (parent && parent.prelude.startsWith("@")) parent = parent.parent;
    if (!parent || !parent.prelude || parent.prelude.startsWith("@")) return node.prelude;
    const outer = selectorOf(parent);
    if (!outer) return node.prelude;
    const parts = splitTop(node.prelude);
    const outers = splitTop(outer);
    return parts.flatMap((part) => outers.map((o) => (part.includes("&") ? part.replaceAll("&", o) : `${o} ${part}`))).join(", ");
  }

  function finish(node) {
    const kf = node.parent && /^@(-\w+-)?keyframes\b/i.test(node.parent.prelude);
    if (/^@(-\w+-)?keyframes\b/i.test(node.prelude)) {
      keyframes.push({ name: node.prelude.split(/\s+/)[1] || "", frames: node.frames || [], context: contextOf(node), ...at(node.start) });
      return;
    }
    if (kf) {
      (node.parent.frames ||= []).push({ selector: node.prelude, decls: node.decls });
      return;
    }
    if (node.prelude.startsWith("@")) {
      if (/^@font-face/i.test(node.prelude)) rules.push({ selector: "@font-face", decls: node.decls, context: contextOf(node), ...at(node.start) });
      return;
    }
    if (!node.decls.length) return;
    rules.push({ selector: selectorOf(node), decls: node.decls, context: contextOf(node), ...at(node.start) });
  }

  // Rules are pushed as their blocks close; restore source order.
  rules.sort((a, b) => a.line - b.line || a.col - b.col);
  return { rules, keyframes, imports };
}

/* --------------------------------------------------------------- values */

const NAMED_SIZES = { "xx-small": 9, "x-small": 10, small: 13, medium: 16, large: 18, "x-large": 24, "xx-large": 32, "xxx-large": 48 };

export function resolveVars(value, vars, depth = 0) {
  if (value == null) return null;
  if (depth > 16) return null;
  let out = "", i = 0;
  for (;;) {
    const idx = value.indexOf("var(", i);
    if (idx < 0) { out += value.slice(i); break; }
    out += value.slice(i, idx);
    let d = 0, j = idx + 3;
    for (; j < value.length; j++) {
      if (value[j] === "(") d++;
      else if (value[j] === ")") { d--; if (d === 0) break; }
    }
    const inner = value.slice(idx + 4, j);
    const parts = splitTop(inner);
    const name = (parts[0] || "").trim();
    const fallback = inner.includes(",") ? inner.slice(inner.indexOf(",") + 1).trim() : null;
    let replacement = vars.get(name);
    if (replacement == null) replacement = fallback;
    if (replacement == null) return null;
    const resolved = resolveVars(replacement, vars, depth + 1);
    if (resolved == null) return null;
    out += resolved;
    i = j + 1;
  }
  return out;
}

function unitToPx(n, unit, ctx) {
  switch (unit) {
    case "": return { v: n, len: false };
    case "px": return { v: n, len: true };
    case "rem": return { v: n * ctx.root, len: true };
    case "em": case "%": return { v: (unit === "%" ? n / 100 : n) * ctx.em, len: true };
    case "vw": case "svw": case "lvw": case "dvw": case "cqw": case "cqi": return { v: (n * ctx.w) / 100, len: true };
    case "vh": case "svh": case "lvh": case "dvh": case "cqh": case "cqb": return { v: (n * ctx.h) / 100, len: true };
    case "vmin": case "cqmin": return { v: (n * Math.min(ctx.w, ctx.h)) / 100, len: true };
    case "vmax": case "cqmax": return { v: (n * Math.max(ctx.w, ctx.h)) / 100, len: true };
    case "pt": return { v: (n * 4) / 3, len: true };
    case "pc": return { v: n * 16, len: true };
    case "in": return { v: n * 96, len: true };
    case "cm": return { v: (n * 96) / 2.54, len: true };
    case "mm": return { v: (n * 96) / 25.4, len: true };
    case "ch": case "ex": return { v: n * ctx.em * 0.5, len: true };
    case "lh": return { v: n * ctx.em * 1.2, len: true };
    default: return null;
  }
}

/**
 * Evaluate a CSS length expression to pixels. Returns null when it cannot be
 * resolved (keywords such as inherit, unknown functions, unresolved var()).
 */
export function toPx(raw, vars = new Map(), ctx = {}) {
  const c = { w: VIEWPORT.w, h: VIEWPORT.h, root: ROOT_PX, em: ROOT_PX, ...ctx };
  let value = resolveVars(String(raw).trim(), vars);
  if (value == null) return null;
  value = value.trim().toLowerCase();
  if (value in NAMED_SIZES) return NAMED_SIZES[value];
  const src = value;
  let pos = 0;
  const ws = () => { while (pos < src.length && /\s/.test(src[pos])) pos++; };
  const fail = () => { throw new Error("unresolvable"); };

  function number() {
    const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?([a-z%]*)/.exec(src.slice(pos));
    if (!m) return null;
    pos += m[0].length;
    const n = Number.parseFloat(m[0]);
    const r = unitToPx(n, m[1], c);
    if (!r) fail();
    return r;
  }
  function primary() {
    ws();
    if (src[pos] === "(") { pos++; const v = sum(); ws(); if (src[pos] !== ")") fail(); pos++; return v; }
    const fn = /^([a-z-]+)\(/.exec(src.slice(pos));
    if (fn) {
      pos += fn[0].length;
      const args = [];
      for (;;) { args.push(sum()); ws(); if (src[pos] === ",") { pos++; continue; } if (src[pos] === ")") { pos++; break; } fail(); }
      const name = fn[1];
      if (name === "calc") return args[0];
      if (name === "min") return { v: Math.min(...args.map((a) => a.v)), len: args.some((a) => a.len) };
      if (name === "max") return { v: Math.max(...args.map((a) => a.v)), len: args.some((a) => a.len) };
      if (name === "clamp" && args.length === 3) return { v: Math.max(args[0].v, Math.min(args[1].v, args[2].v)), len: true };
      fail();
    }
    if (src[pos] === "-" && src[pos + 1] && !/[\d.]/.test(src[pos + 1])) { pos++; const v = primary(); return { v: -v.v, len: v.len }; }
    const n = number();
    if (!n) fail();
    return n;
  }
  function product() {
    let left = primary();
    for (;;) {
      ws();
      const op = src[pos];
      if (op !== "*" && op !== "/") return left;
      pos++;
      const right = primary();
      if (op === "*") left = { v: left.v * right.v, len: left.len || right.len };
      else { if (right.len || right.v === 0) fail(); left = { v: left.v / right.v, len: left.len }; }
    }
  }
  function sum() {
    let left = product();
    for (;;) {
      const save = pos;
      ws();
      const op = src[pos];
      if ((op === "+" || op === "-") && /\s/.test(src[pos + 1] || "")) {
        pos++;
        const right = product();
        left = { v: op === "+" ? left.v + right.v : left.v - right.v, len: left.len || right.len };
      } else { pos = save; return left; }
    }
  }
  try {
    const result = sum();
    ws();
    if (pos !== src.length) return null;
    return result.len || result.v === 0 ? result.v : null;
  } catch {
    return null;
  }
}

/** The font-size inside a `font:` shorthand, if one can be found. */
export function fontShorthandSize(value, vars, ctx) {
  const resolved = resolveVars(value, vars);
  if (!resolved) return null;
  for (const token of splitTop(resolved, " ")) {
    const size = token.split("/")[0];
    if (/^[\d.]|^(clamp|min|max|calc)\(/i.test(size) && !/^\d+$/.test(size)) {
      const px = toPx(size, vars, ctx);
      if (px != null) return px;
    }
  }
  return null;
}

/* ---------------------------------------------------------------- media */

export function mediaMatches(prelude, env = { ...VIEWPORT, reduce: false }) {
  const query = prelude.replace(/^@media\s*/i, "").trim().toLowerCase();
  if (!query) return true;
  return splitTop(query).some((part) => {
    let negate = false;
    let q = part.trim();
    if (q.startsWith("not ")) { negate = true; q = q.slice(4); }
    q = q.replace(/^only\s+/, "");
    let ok = true;
    if (/^print\b/.test(q)) ok = false;
    for (const m of q.matchAll(/\(([^()]*)\)/g)) {
      if (!featureMatches(m[1].trim(), env)) { ok = false; break; }
    }
    return negate ? !ok : ok;
  });
}

function featureMatches(feature, env) {
  const px = (v) => toPx(v, new Map(), { root: 16, em: 16 });
  let m = feature.match(/^(min|max)-(width|height)\s*:\s*(.+)$/);
  if (m) {
    const size = px(m[3]);
    if (size == null) return true;
    const actual = m[2] === "width" ? env.w : env.h;
    return m[1] === "min" ? actual >= size : actual <= size;
  }
  m = feature.match(/^(?:([\d.]+[a-z]*)\s*(<=|<|>=|>)\s*)?(width|height)(?:\s*(<=|<|>=|>)\s*([\d.]+[a-z]*))?$/);
  if (m) {
    const actual = m[3] === "width" ? env.w : env.h;
    const cmp = (a, op, b) => (op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : a >= b);
    if (m[1] && !cmp(px(m[1]), m[2], actual)) return false;
    if (m[5] && !cmp(actual, m[4], px(m[5]))) return false;
    return true;
  }
  m = feature.match(/^([\w-]+)\s*:\s*([\w-]+)$/);
  if (!m) return true;
  const [, name, value] = m;
  switch (name) {
    case "prefers-reduced-motion": return value === "reduce" ? env.reduce : !env.reduce;
    case "hover": case "any-hover": return value === "hover";
    case "pointer": case "any-pointer": return value === "fine";
    case "orientation": return value === "landscape";
    case "prefers-color-scheme": return value === "light";
    case "forced-colors": case "inverted-colors": return value === "none";
    case "prefers-contrast": return value === "no-preference";
    case "display-mode": return value === "browser";
    case "scripting": return value === "enabled";
    default: return true;
  }
}

const isReduceContext = (ctx) => ctx.some((p) => /prefers-reduced-motion\s*:\s*reduce/i.test(p));
const isNoPreferenceContext = (ctx) => ctx.some((p) => /prefers-reduced-motion\s*:\s*no-preference/i.test(p));
/** Applies to a 1440×900 screen with default preferences. */
const appliesAtDesktop = (ctx) => ctx.every((p) => (p.startsWith("@media") ? mediaMatches(p) : !p.startsWith("@container")));

/* ----------------------------------------------------------------- HTML */

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const OPAQUE = new Set(["script", "style", "svg", "template", "noscript", "textarea", "title", "math"]);

/** A lightweight element tree; good enough for structural pattern checks. */
export function parseHtml(html) {
  const root = { tag: "#root", cls: "", children: [], offset: 0 };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let m;
  while ((m = re.exec(html))) {
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
      continue;
    }
    const cls = (m[3].match(/\sclass\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i) || [])
      .slice(2).find((v) => v != null) || "";
    const node = { tag, cls: cls.trim().replace(/\s+/g, " "), children: [], offset: m.index };
    stack[stack.length - 1].children.push(node);
    if (OPAQUE.has(tag)) {
      const close = html.toLowerCase().indexOf(`</${tag}`, re.lastIndex);
      if (close >= 0) re.lastIndex = close;
      continue;
    }
    if (!VOID.has(tag) && !m[3].trim().endsWith("/")) stack.push(node);
  }
  return root;
}

function pageIndex(html) {
  const tags = new Set(), classes = new Set(), ids = new Set(), attrs = new Set();
  for (const m of html.matchAll(/<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    tags.add(m[1].toLowerCase());
    for (const a of m[2].matchAll(/([\w:-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+))?/g)) {
      const name = a[1].toLowerCase();
      attrs.add(name);
      const val = a[3] ?? a[4] ?? "";
      if (name === "class") for (const c of val.split(/\s+/)) if (c) classes.add(c);
      if (name === "id" && val) ids.add(val);
    }
  }
  return { tags, classes, ids, attrs };
}

/**
 * Does any comma part of `selector` plausibly match something in this page's
 * HTML? Every compound (ancestors included) must have its tag, classes, ids
 * and attribute names somewhere in the page. A necessary condition, not a
 * full match — but it stops one page's hero rule speaking for 200 others.
 */
export function selectorPresent(selector, index) {
  return splitTop(selector).some((part) => {
    const compounds = splitTop(part.replace(/\s*([>+~])\s*/g, " "), " ");
    return compounds.every((compound) => {
      const c = compound
        .replace(/::?[\w-]+\((?:[^()]|\([^()]*\))*\)/g, "")
        .replace(/::?[\w-]+/g, "");
      if (!c || c === "*" || c === "&") return true;
      const tag = c.match(/^[a-zA-Z][\w-]*/)?.[0]?.toLowerCase();
      if (tag && !index.tags.has(tag)) return false;
      for (const m of c.matchAll(/\.((?:\\.|[\w-])+)/g)) if (!index.classes.has(m[1].replace(/\\/g, ""))) return false;
      for (const m of c.matchAll(/#((?:\\.|[\w-])+)/g)) if (!index.ids.has(m[1].replace(/\\/g, ""))) return false;
      for (const m of c.matchAll(/\[\s*([\w:-]+)/g)) if (!index.attrs.has(m[1].toLowerCase())) return false;
      return true;
    });
  });
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", nbsp: " ", hellip: "…" };
function decode(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, body) => {
    if (body[0] === "#") {
      const hex = body[1].toLowerCase() === "x";
      const cp = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : entity;
    }
    return ENTITIES[body.toLowerCase()] ?? entity;
  });
}

/** Visible text runs with their source offsets (head, script, style, svg… removed). */
export function visibleText(html) {
  const blanked = html
    .replace(/<head[\s>][\s\S]*?<\/head>/i, (s) => s.replace(/[^\n]/g, " "))
    .replace(/<(script|style|noscript|template|svg|math|textarea)\b[\s\S]*?<\/\1>/gi, (s) => s.replace(/[^\n]/g, " "))
    .replace(/<!--[\s\S]*?-->/g, (s) => s.replace(/[^\n]/g, " "));
  const runs = [];
  const re = /<[^>]*>/g;
  let last = 0, m;
  while ((m = re.exec(blanked + "<end>"))) {
    const raw = blanked.slice(last, m.index);
    if (raw.trim()) runs.push({ text: decode(raw), offset: last + (raw.length - raw.trimStart().length) });
    last = m.index + m[0].length;
    if (m.index >= blanked.length) break;
  }
  return runs;
}

/* -------------------------------------------------------------- loading */

async function htmlFiles(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await htmlFiles(full, out);
    else if (entry.name === "index.html") out.push(full);
  }
  return out;
}

/**
 * Load the site: indexable pages, each with the parsed stylesheets it links.
 * Stylesheets are parsed once and shared between pages.
 */
export async function loadSite(dist, label = (p) => p) {
  const sheetCache = new Map();
  const missing = new Set();

  function loadSheet(file, seen = new Set()) {
    if (seen.has(file)) return [];
    seen.add(file);
    if (!sheetCache.has(file)) {
      if (!existsSync(file)) { missing.add(label(file)); sheetCache.set(file, null); }
      else sheetCache.set(file, { file: label(file), ...parseCss(readFileSync(file, "utf8"), label(file)) });
    }
    const sheet = sheetCache.get(file);
    if (!sheet) return [];
    const chain = [];
    for (const imp of sheet.imports) {
      if (/^https?:|^\/\//i.test(imp.href)) continue;
      const target = imp.href.startsWith("/") ? join(dist, imp.href.split(/[?#]/)[0]) : resolve(dirname(file), imp.href.split(/[?#]/)[0]);
      chain.push(...loadSheet(target, seen));
    }
    chain.push(sheet);
    return chain;
  }

  const pages = [];
  for (const file of (await htmlFiles(dist)).sort()) {
    const html = readFileSync(file, "utf8");
    if (/<meta[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html)) continue;
    const route = `/${relative(dist, file).replace(/index\.html$/, "")}`;
    const sheets = [];
    for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
      const tag = m[0];
      if (!/rel=["']?[^"'>]*\bstylesheet\b/i.test(tag)) continue;
      const media = tag.match(/\bmedia=["']([^"']*)["']/i)?.[1];
      if (media && /^print$/i.test(media.trim()) && !/onload=/i.test(tag)) continue;
      const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
      if (!href || /^https?:|^\/\//i.test(href)) continue;
      const clean = decode(href).split(/[?#]/)[0];
      const target = clean.startsWith("/") ? join(dist, clean) : resolve(dirname(file), clean);
      sheets.push(...loadSheet(target));
    }
    for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      const offset = m.index + m[0].indexOf(">") + 1;
      sheets.push({ file: label(file), inline: true, ...parseCss(m[1], label(file), offset, html) });
    }
    pages.push({ file, label: label(file), route, html, sheets, index: pageIndex(html), lines: lineIndex(html) });
  }
  return { pages, missing: [...missing] };
}

/* --------------------------------------------------------------- checks */

const DISPLAY_SEL = /(^|[\s>+~(,])h1(?![\w-])|[.#][\w-]*(display|hero|headline|poster|jumbo|giant|title|masthead|wordmark)[\w-]*/i;
const BODY_SEL = /^(html\s+)?body$|^:root\s+body$/i;
const LABEL_SEL = /label|meta|eyebrow|kicker|tag|badge|caption|overline|stamp|chip|time|date|byline|code|kbd|mono|stat|count|index|num/i;
const MONO_FAMILY = /monospace|\bmono\b|[\w-]mono\b|courier|consolas|menlo|monaco|jetbrains|fira code|source code|plex mono|sf mono|roboto mono|space mono|dm mono|geist mono/i;
const MOTION_SAFE_PROPS = new Set(["transform", "opacity", "translate", "scale", "rotate", "visibility", "display", "overlay", "content-visibility"]);
const BANLIST = [
  ["seamless", /\bseamless(?:ly)?\b/gi],
  ["elevate", /\belevat(?:e|es|ed|ing)\b/gi],
  ["unlock", /\bunlock(?:s|ed|ing)?\b/gi],
  ["robust", /\brobust(?:ly|ness)?\b/gi],
  ["leverage", /\bleverag(?:e|es|ed|ing)\b/gi],
  ["in today's fast-paced", /\bin today['’]s fast[-\s]paced\b/gi],
];
/**
 * Literal, technical senses the banlist is not about: a registrar "unlock",
 * an "elevated train". Counted separately and reported, never silently dropped.
 */
const LITERAL_SENSE = [
  /\belevated\s+(train|subway|line|track|platform|railway)/i,
  /\bunlock\w*\s+(?:(?:a|an|the|your|their|its|my)\s+)?(?:\w+\s+)?(domain|account|phone|device|door|screen|sim|bootloader|registrar|transfer|laptop|computer|ipad|iphone)s?\b/i,
  /\b(before|after|without)\s+unlocking\b/i,
];
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u;

const where = (loc) => `${loc.file}:${loc.line}:${loc.col}`;
const short = (s, n = 70) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Custom properties visible to a page; :root/html/body win over anything else. */
function varsFor(sheets) {
  const vars = new Map();
  const global = new Map();
  for (const sheet of sheets) for (const rule of sheet.rules) {
    if (!appliesAtDesktop(rule.context)) continue;
    const isGlobal = /^(:root|html|body|:host|\*)$/i.test(rule.selector.trim()) || splitTop(rule.selector).some((s) => /^(:root|html)$/i.test(s));
    for (const d of rule.decls) if (d.prop.startsWith("--")) (isGlobal ? global : vars).set(d.prop, d.value);
  }
  for (const [k, v] of global) vars.set(k, v);
  return vars;
}

function rootPx(sheets, vars) {
  let root = ROOT_PX;
  for (const sheet of sheets) for (const rule of sheet.rules) {
    if (!appliesAtDesktop(rule.context) || !/^(html|:root)$/i.test(rule.selector.trim())) continue;
    for (const d of rule.decls) if (d.prop === "font-size") {
      const px = toPx(d.value, vars, { root: ROOT_PX, em: ROOT_PX });
      if (px) root = px;
    }
  }
  return root;
}

function fontSizeOf(decls, vars, ctx) {
  let size = null, loc = null;
  for (const d of decls) {
    if (d.prop === "font-size") { const px = toPx(d.value, vars, ctx); if (px != null) { size = px; loc = d; } }
    if (d.prop === "font") { const px = fontShorthandSize(d.value, vars, ctx); if (px != null) { size = px; loc = d; } }
  }
  return size == null ? null : { size, loc };
}

export function typeScale(page) {
  const vars = varsFor(page.sheets);
  const root = rootPx(page.sheets, vars);
  const ctx = { root, em: root };
  let body = null, display = null, displayFallback = null;
  for (const sheet of page.sheets) for (const rule of sheet.rules) {
    if (!appliesAtDesktop(rule.context) || rule.selector === "@font-face") continue;
    const sel = rule.selector.trim();
    const fs = fontSizeOf(rule.decls, vars, ctx);
    if (!fs) continue;
    if (splitTop(sel).some((s) => BODY_SEL.test(s))) body = { ...fs, selector: sel };
    if (DISPLAY_SEL.test(sel)) {
      const candidate = { ...fs, selector: sel };
      if (selectorPresent(sel, page.index)) { if (!display || fs.size > display.size) display = candidate; }
      else if (!displayFallback || fs.size > displayFallback.size) displayFallback = candidate;
    }
  }
  if (!body) body = { size: root, loc: null, selector: "(root default)" };
  const chosen = display || null;
  return { root, body, display: chosen, displayFallback, ratio: chosen ? chosen.size / body.size : null };
}

function letterSpacingEm(decls, vars, size) {
  for (const d of [...decls].reverse()) {
    if (d.prop !== "letter-spacing") continue;
    const v = resolveVars(d.value, vars);
    if (!v) return null;
    const em = v.trim().match(/^(-?[\d.]+)em$/);
    if (em) return { em: Number(em[1]), loc: d };
    const px = toPx(v, vars, { em: size });
    if (px != null) return { em: px / size, loc: d };
    if (v.trim() === "normal" || v.trim() === "0") return { em: 0, loc: d };
  }
  return null;
}

function share(passed, total) { return total ? passed / total : 1; }

/** Groups failing pages by a key so 200 identical findings print once. */
function grouped(items, keyOf, render) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()]
    .sort((a, b) => b.length - a.length)
    .map((list) => render(list[0], list.length, list));
}

const uniqueSheets = (pages) => {
  const seen = new Map();
  for (const p of pages) for (const s of p.sheets) if (!seen.has(s)) seen.set(s, s);
  return [...seen.values()];
};

export function parseTransition(value) {
  return splitTop(value).map((segment) => {
    const tokens = splitTop(segment, " ");
    let prop = null, timing = null, durations = 0;
    for (const t of tokens) {
      const lower = t.toLowerCase();
      if (/^-?[\d.]+m?s$/.test(lower)) durations++;
      else if (/^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$/.test(lower) || /^(cubic-bezier|steps|linear)\(/.test(lower)) timing = lower;
      else if (/^(allow-discrete|normal|initial|inherit|unset)$/.test(lower)) continue;
      else if (!prop) prop = lower;
    }
    return { prop: prop || "all", explicitProp: Boolean(prop), timing, durations, segment };
  });
}

export function runChecks(site) {
  const { pages } = site;
  const sheets = uniqueSheets(pages);
  const allRules = sheets.flatMap((s) => s.rules.map((r) => ({ ...r, sheet: s })));
  const results = {};
  const pageTotal = pages.length;

  /* Typography — scale contrast */
  {
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      const t = typeScale(page);
      if (t.ratio != null && t.ratio >= 10) { pass++; continue; }
      fails.push({ page, t });
    }
    results.scale = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages reach 10:1`,
      evidence: grouped(fails, (f) => `${f.t.display?.loc ? where(f.t.display.loc) : "none"}|${f.t.body.loc ? where(f.t.body.loc) : "root"}`, (f, n) => {
        const d = f.t.display, b = f.t.body;
        const bodyText = `body ${b.size.toFixed(1)}px (${b.loc ? `${short(b.selector, 30)} ${where(b.loc)}` : "root default"})`;
        if (!d) {
          const fb = f.t.displayFallback;
          return `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: no display rule matches this page's HTML${fb ? ` (largest display rule in its CSS: ${fb.size.toFixed(1)}px ${short(fb.selector, 40)} ${where(fb.loc)})` : ""}; ${bodyText}`;
        }
        return `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: ${f.t.ratio.toFixed(1)}:1 — display ${d.size.toFixed(1)}px (${short(d.selector, 40)} ${where(d.loc)}) vs ${bodyText}`;
      }),
    };
  }

  /* Typography — negative tracking on display type */
  {
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      const vars = varsFor(page.sheets);
      const t = typeScale(page);
      const display = t.display;
      if (!display) { fails.push({ page, why: "no display rule matches this page's HTML", key: "none" }); continue; }
      let tracking = null;
      for (const sheet of page.sheets) for (const rule of sheet.rules) {
        if (!appliesAtDesktop(rule.context) || rule.selector !== display.selector) continue;
        tracking = letterSpacingEm(rule.decls, vars, display.size) ?? tracking;
      }
      if (tracking && tracking.em <= -0.015 && tracking.em >= -0.06) { pass++; continue; }
      fails.push({ page, key: where(display.loc), why: tracking ? `display ${short(display.selector, 40)} tracks ${tracking.em.toFixed(3)}em (${where(tracking.loc)})` : `display ${short(display.selector, 40)} (${where(display.loc)}) sets no letter-spacing` });
    }
    results.tracking = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages track display type between -0.02em and -0.05em (±0.01em)`,
      evidence: grouped(fails, (f) => `${f.key}|${f.why}`, (f, n) => `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: ${f.why}`),
    };
  }

  /* Typography — monospace for metadata/labels */
  {
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      const vars = varsFor(page.sheets);
      let labelled = false, anywhere = false;
      for (const sheet of page.sheets) for (const rule of sheet.rules) {
        if (rule.selector === "@font-face") continue;
        const fam = rule.decls.find((d) => d.prop === "font-family" || d.prop === "font");
        if (!fam) continue;
        const resolved = resolveVars(fam.value, vars) || fam.value;
        if (!MONO_FAMILY.test(resolved)) continue;
        if (!selectorPresent(rule.selector, page.index)) continue;
        anywhere = true;
        if (LABEL_SEL.test(rule.selector)) { labelled = true; break; }
      }
      if (labelled) pass++;
      else fails.push({ page, why: anywhere ? "a monospace face is used, but not on any label/metadata selector" : "no monospace face applies to this page" });
    }
    results.mono = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages set metadata/labels in a monospace face`,
      evidence: grouped(fails, (f) => `${f.page.sheets.map((s) => s.file).join(",")}|${f.why}`, (f, n) => `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: ${f.why} (stylesheets: ${[...new Set(f.page.sheets.map((s) => s.file))].join(", ") || "none"})`),
    };
  }

  /* Typography — Inter as an unexamined default */
  {
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      const vars = varsFor(page.sheets);
      let family = null;
      for (const sheet of page.sheets) for (const rule of sheet.rules) {
        if (!appliesAtDesktop(rule.context) || !splitTop(rule.selector).some((s) => /^(html|body|:root)$/i.test(s))) continue;
        for (const d of rule.decls) if (d.prop === "font-family") family = { value: resolveVars(d.value, vars) || d.value, loc: d };
      }
      if (family && /^["']?inter\b/i.test(family.value.trim())) fails.push({ page, family });
      else pass++;
    }
    results.inter = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages use a body face other than Inter`,
      evidence: grouped(fails, (f) => where(f.family.loc), (f, n) => `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: body font-family "${short(f.family.value, 50)}" (${where(f.family.loc)})`),
    };
  }

  /* Composition — three identical cards in a row */
  {
    // Classes laid out as a multi-column row at desktop: a grid with three or
    // more (or auto-fit/auto-fill) tracks, or a flex container left in row
    // direction. A vertical stack of three is not "three cards in a row".
    const gridClasses = new Set();
    for (const rule of allRules) {
      if (!appliesAtDesktop(rule.context)) continue;
      const cols = rule.decls.find((d) => d.prop === "grid-template-columns" || d.prop === "grid-template");
      const display = rule.decls.find((d) => d.prop === "display");
      const direction = rule.decls.find((d) => d.prop === "flex-direction" || d.prop === "flex-flow");
      const multiColumn = cols && (/repeat\(\s*(3|auto-fit|auto-fill)\b/.test(cols.value) || splitTop(cols.value.split("/").pop(), " ").length >= 3);
      const flexRow = display && /flex/.test(display.value) && !(direction && /column/.test(direction.value));
      if (!multiColumn && !flexRow) continue;
      for (const part of splitTop(rule.selector)) {
        const compounds = splitTop(part.replace(/\s*([>+~])\s*/g, " "), " ");
        for (const m of (compounds[compounds.length - 1] || "").matchAll(/\.((?:\\.|[\w-])+)/g)) gridClasses.add(m[1]);
      }
    }
    const signature = (node, depth = 0) => (depth > 2 ? node.tag : `${node.tag}.${node.cls}[${node.children.filter((c) => !OPAQUE.has(c.tag) || c.tag === "svg").map((c) => signature(c, depth + 1)).join(",")}]`);
    const hasCopy = (node) => node.children.some((c) => /^(h[2-5]|p)$/.test(c.tag) || hasCopy(c));
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      const hits = [];
      const walk = (node) => {
        const kids = node.children.filter((c) => !["script", "template", "style", "link", "meta"].includes(c.tag));
        if (kids.length === 3 && kids[0].cls && kids.every((k) => k.tag === kids[0].tag && k.cls === kids[0].cls)) {
          const sig = signature(kids[0]);
          const isRow = node.cls.split(" ").some((c) => gridClasses.has(c));
          if (isRow && kids.every((k) => signature(k) === sig && hasCopy(k))) hits.push({ node, kid: kids[0] });
        }
        node.children.forEach(walk);
      };
      walk(parseHtml(page.html));
      if (!hits.length) { pass++; continue; }
      for (const h of hits) fails.push({ page, ...h, loc: page.lines(h.node.offset) });
    }
    results.cards = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages have no row of three structurally identical cards`,
      evidence: grouped(fails, (f) => `${f.node.cls}|${f.kid.cls}`, (f, n, list) => `${f.page.route}${new Set(list.map((x) => x.page)).size > 1 ? ` +${new Set(list.map((x) => x.page)).size - 1} pages` : ""}: <${f.node.tag} class="${short(f.node.cls, 40)}"> holds 3 identical <${f.kid.tag} class="${short(f.kid.cls, 30)}"> (${f.page.label}:${f.loc.line})`),
    };
  }

  /* Composition — centred everything */
  {
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      let center = 0, total = 0, globalCenter = null;
      for (const sheet of page.sheets) for (const rule of sheet.rules) {
        if (!appliesAtDesktop(rule.context)) continue;
        const d = rule.decls.find((x) => x.prop === "text-align");
        if (!d || !selectorPresent(rule.selector, page.index)) continue;
        total++;
        if (/^center$/i.test(d.value)) {
          center++;
          if (splitTop(rule.selector).some((s) => /^(html|body|main|:root)$/i.test(s))) globalCenter = d;
        }
      }
      const ratio = total ? center / total : 0;
      if (globalCenter || (total >= 6 && ratio > 0.6)) fails.push({ page, globalCenter, center, total });
      else pass++;
    }
    results.centred = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages are not centred-everything (no centred html/body/main; ≤60% of text-align rules centred)`,
      evidence: grouped(fails, (f) => (f.globalCenter ? where(f.globalCenter) : `${f.center}/${f.total}`), (f, n) => `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: ${f.globalCenter ? `page root is centred (${where(f.globalCenter)})` : `${f.center} of ${f.total} text-align rules are centred`}`),
    };
  }

  /* Composition — decorative gradient blobs */
  const blobRules = allRules.filter((r) => {
    const bg = r.decls.find((d) => /^background(-image)?$/.test(d.prop) && /(radial|linear|conic)-gradient\(/i.test(d.value));
    if (!bg) return false;
    const blur = r.decls.find((d) => d.prop === "filter" && /blur\(\s*([\d.]+)/.test(d.value));
    const blurPx = blur ? Number(blur.value.match(/blur\(\s*([\d.]+)/)[1]) : 0;
    return blurPx >= 12 || /(^|[.#-])(blob|orb|aurora|mesh-gradient|glow-ball)/i.test(r.selector);
  });
  {
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      const own = new Set(page.sheets);
      const hits = blobRules.filter((r) => own.has(r.sheet) && selectorPresent(r.selector, page.index));
      if (hits.length) fails.push({ page, hits }); else pass++;
    }
    results.blobs = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages carry no decorative gradient blob (gradient + blur ≥12px, or blob/orb naming)`,
      evidence: grouped(fails, (f) => f.hits.map(where).join(","), (f, n) => `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: ${f.hits.slice(0, 3).map((r) => `${short(r.selector, 40)} (${where(r)})`).join("; ")}`),
    };
  }

  /* Composition — uniform 1px gray borders */
  {
    const neutral = (v) => {
      const s = v.toLowerCase();
      if (/\b(gray|grey|silver|gainsboro|lightgr[ae]y|darkgr[ae]y|dimgr[ae]y)\b/.test(s)) return true;
      const hex = s.match(/#([0-9a-f]{3,8})\b/);
      if (hex) {
        let h = hex[1];
        if (h.length <= 4) h = h.split("").map((c) => c + c).join("");
        const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
        return Math.max(r, g, b) - Math.min(r, g, b) <= 12 && Math.max(r, g, b) > 20 && Math.min(r, g, b) < 240;
      }
      const rgb = s.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/);
      if (rgb) { const [r, g, b] = rgb.slice(1, 4).map(Number); return Math.max(r, g, b) - Math.min(r, g, b) <= 12; }
      return false;
    };
    let total = 0;
    const gray = [];
    for (const rule of allRules) {
      const vars = new Map();
      for (const d of rule.decls) {
        if (!/^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?$/.test(d.prop)) continue;
        if (/^(none|0|unset|initial|inherit)$/i.test(d.value.trim())) continue;
        total++;
        const v = resolveVars(d.value, vars) || d.value;
        if (/\b1px\b/.test(v) && /\bsolid\b/.test(v) && neutral(v)) gray.push({ rule, d });
      }
    }
    const ratio = total ? gray.length / total : 0;
    const failed = gray.length >= 10 && ratio > 0.5;
    results.borders = {
      earned: failed ? 0 : 1,
      summary: `${gray.length} of ${total} border declarations are 1px solid neutral gray (${(ratio * 100).toFixed(0)}%; fails above 50% with ≥10)`,
      evidence: failed ? gray.slice(0, 40).map(({ rule, d }) => `${short(rule.selector, 50)}: border ${short(d.value, 40)} (${where(d)})`) : [],
    };
  }

  /* Motion — reduced-motion coverage */
  {
    const fails = [];
    let pass = 0, motionPages = 0;
    for (const page of pages) {
      let moves = null, reduce = false;
      for (const sheet of page.sheets) {
        for (const rule of sheet.rules) {
          if (isReduceContext(rule.context)) { reduce = true; continue; }
          if (isNoPreferenceContext(rule.context)) continue;
          const d = rule.decls.find((x) => (/^(transition|animation)(-name|-duration)?$/.test(x.prop)) && !/^(none|0s?|unset|initial)$/i.test(x.value.trim()));
          if (d && !moves) moves = d;
        }
        for (const k of sheet.keyframes) if (isReduceContext(k.context)) reduce = true;
      }
      if (!moves) continue;
      motionPages++;
      if (reduce) pass++; else fails.push({ page, moves });
    }
    results.reduced = {
      earned: share(pass, motionPages),
      summary: `${pass} of ${motionPages} pages with CSS motion also load a prefers-reduced-motion: reduce block`,
      evidence: grouped(fails, (f) => f.page.sheets.map((s) => s.file).join(","), (f, n) => `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: animates (${f.moves.prop} at ${where(f.moves)}) with no reduce block in its CSS`),
    };
  }

  /* Motion — transitions/keyframes animate transform/opacity only;
     no transition: all; no bare ease/linear */
  {
    let total = 0, compliant = 0;
    const offenders = [], allHits = [], timingHits = [];
    let timed = 0, timingOk = 0;
    for (const rule of allRules) {
      if (isReduceContext(rule.context)) continue;
      const infinite = rule.decls.some((d) => /^animation(-iteration-count)?$/.test(d.prop) && /\binfinite\b/.test(d.value)) || rule.decls.some((d) => d.prop === "animation-timeline");
      for (const d of rule.decls) {
        if (d.prop === "transition" || d.prop === "transition-property") {
          if (/^(none|unset|initial|inherit)$/i.test(d.value.trim())) continue;
          const segs = d.prop === "transition" ? parseTransition(d.value) : splitTop(d.value).map((p) => ({ prop: p.toLowerCase(), explicitProp: true }));
          total++;
          const bad = segs.filter((s) => !MOTION_SAFE_PROPS.has(s.prop) && !s.prop.startsWith("--"));
          if (!bad.length) compliant++;
          else offenders.push({ rule, d, props: [...new Set(bad.map((s) => s.prop))] });
          for (const s of segs) if (s.prop === "all") allHits.push({ rule, d, implicit: !s.explicitProp });
          if (d.prop === "transition") {
            for (const s of segs) {
              if (!s.durations) continue;
              timed++;
              const t = s.timing;
              if (t === null) timingHits.push({ rule, d, why: "no timing function (defaults to ease)" });
              else if (t === "ease" || (t === "linear" && !infinite)) timingHits.push({ rule, d, why: `bare ${t}` });
              else timingOk++;
            }
          }
        }
        if (d.prop === "transition-timing-function" || d.prop === "animation-timing-function") {
          for (const t of splitTop(d.value)) {
            timed++;
            const lower = t.toLowerCase();
            if (lower === "ease" || (lower === "linear" && !infinite)) timingHits.push({ rule, d, why: `bare ${lower}` });
            else timingOk++;
          }
        }
        if (d.prop === "animation" && !/^none$/i.test(d.value.trim())) {
          for (const seg of splitTop(d.value)) {
            const tokens = splitTop(seg, " ").map((t) => t.toLowerCase());
            if (!tokens.some((t) => /^-?[\d.]+m?s$/.test(t))) continue;
            timed++;
            const t = tokens.find((x) => /^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$/.test(x) || /^(cubic-bezier|steps|linear)\(/.test(x));
            const loops = infinite || tokens.includes("infinite");
            if (!t) timingHits.push({ rule, d, why: "no timing function (defaults to ease)" });
            else if (t === "ease" || (t === "linear" && !loops)) timingHits.push({ rule, d, why: `bare ${t}` });
            else timingOk++;
          }
        }
      }
    }
    for (const sheet of sheets) for (const k of sheet.keyframes) {
      if (isReduceContext(k.context)) continue;
      const props = new Set(k.frames.flatMap((f) => f.decls.map((d) => d.prop)));
      const bad = [...props].filter((p) => !MOTION_SAFE_PROPS.has(p) && !p.startsWith("--") && p !== "offset-distance" && !/timing-function$/.test(p));
      total++;
      if (!bad.length) compliant++;
      else offenders.push({ rule: { selector: `@keyframes ${k.name}` }, d: k, props: bad });
    }
    const topProps = new Map();
    for (const o of offenders) for (const p of o.props) topProps.set(p, (topProps.get(p) || 0) + 1);
    results.motionProps = {
      earned: share(compliant, total),
      summary: `${compliant} of ${total} transitions/keyframes animate only transform/opacity${topProps.size ? `; other properties: ${[...topProps].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([p, n]) => `${p} ×${n}`).join(", ")}` : ""}`,
      evidence: offenders.map((o) => `${short(o.rule.selector, 50)}: ${o.props.join(", ")} (${where(o.d)})`),
    };
    results.transitionAll = {
      earned: allHits.length ? 0 : 1,
      summary: allHits.length ? `${allHits.length} transition(s) animate \`all\` (${allHits.filter((h) => h.implicit).length} implicitly, by omitting the property)` : "no transition animates `all`",
      evidence: allHits.map((h) => `${short(h.rule.selector, 50)}: transition ${short(h.d.value, 40)}${h.implicit ? " (implicit all)" : ""} (${where(h.d)})`),
    };
    results.easing = {
      earned: share(timingOk, timed),
      summary: `${timingOk} of ${timed} timed transitions/animations use a designed curve (bare ease, implicit ease and non-looping linear count against)`,
      evidence: timingHits.map((h) => `${short(h.rule.selector, 50)}: ${h.why} (${where(h.d)})`),
    };
  }

  /* Color — glassmorphism via decorative backdrop-filter */
  {
    // A blur behind a dialog or a full-viewport overlay dims the page for a
    // reason; a frosted header or card is decoration.
    const functional = /dialog|modal|overlay|backdrop|scrim|lightbox|sheet|drawer|popover|::backdrop/i;
    const fullScreen = (r) => r.decls.some((d) => d.prop === "position" && d.value === "fixed") && r.decls.some((d) => d.prop === "inset" && /^0(px)?$/.test(d.value.trim()));
    const glass = allRules.filter((r) => !functional.test(r.selector) && !fullScreen(r) && r.decls.some((d) => /^(-webkit-)?backdrop-filter$/.test(d.prop) && /blur\(/i.test(d.value) && !/blur\(\s*0(px)?\s*\)/i.test(d.value)));
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      const own = new Set(page.sheets);
      const hits = glass.filter((r) => own.has(r.sheet) && selectorPresent(r.selector, page.index));
      if (hits.length) fails.push({ page, hits }); else pass++;
    }
    results.glass = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages use no decorative backdrop-filter blur (dialogs/overlays exempt)`,
      evidence: grouped(fails, (f) => f.hits.map(where).join(","), (f, n) => `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: ${f.hits.slice(0, 3).map((r) => `${short(r.selector, 40)} (${where(r)})`).join("; ")}${f.hits.length > 3 ? ` +${f.hits.length - 3} more` : ""}`),
    };
  }

  /* Details — hover AND focus-visible */
  {
    const strip = (s) => s
      .replace(/:(is|where)\(\s*(?::(?:hover|focus-visible|focus|focus-within|active)\s*,?\s*)+\)/g, "")
      .replace(/:(hover|focus-visible|focus-within|focus|active)\b/g, "")
      .replace(/\s+/g, " ").trim();
    const focusBases = new Set();
    let globalFocus = false;
    const hovers = [];
    for (const rule of allRules) {
      for (const part of splitTop(rule.selector)) {
        if (/:focus(-visible|-within)?\b/.test(part)) {
          focusBases.add(strip(part));
          if (/^(\*|a|button|:where\([^)]*\)|:is\([^)]*\)|)?:focus-visible$/.test(part.trim())) globalFocus = true;
        }
        if (/:hover\b/.test(part)) hovers.push({ rule, part });
      }
    }
    const unpaired = hovers.filter((h) => !(/:focus/.test(h.part)) && !focusBases.has(strip(h.part)));
    const pairShare = share(hovers.length - unpaired.length, hovers.length);
    results.hoverFocus = {
      earned: (globalFocus ? 0.3 : 0) + 0.7 * pairShare,
      summary: `${hovers.length - unpaired.length} of ${hovers.length} :hover selectors have a matching :focus/:focus-visible state; global :focus-visible rule ${globalFocus ? "present" : "absent"} (30% of this check)`,
      evidence: unpaired.map((h) => `${short(h.part, 60)} (${where(h.rule)})`),
    };
  }

  /* Details — branded ::selection */
  {
    const fails = [];
    let pass = 0;
    for (const page of pages) {
      const ok = page.sheets.some((s) => s.rules.some((r) => /::selection/.test(r.selector) && r.decls.some((d) => /^background(-color)?$/.test(d.prop) && !/^(transparent|inherit|initial|unset|none)$/i.test(d.value.trim()))));
      if (ok) pass++; else fails.push({ page });
    }
    results.selection = {
      earned: share(pass, pageTotal),
      summary: `${pass} of ${pageTotal} pages load a branded ::selection colour`,
      evidence: grouped(fails, (f) => f.page.sheets.map((s) => s.file).join(","), (f, n) => `${f.page.route}${n > 1 ? ` +${n - 1} pages` : ""}: no ::selection background in ${[...new Set(f.page.sheets.map((s) => s.file))].join(", ") || "(no stylesheets)"}`),
    };
  }

  /* Details — copy banlist and emoji-as-icon */
  {
    const banFails = [], emojiFails = [], literal = [];
    let banPass = 0, emojiPass = 0;
    for (const page of pages) {
      const runs = visibleText(page.html);
      const bans = [], emojis = [];
      for (const run of runs) {
        for (const [term, re] of BANLIST) {
          re.lastIndex = 0;
          let m;
          while ((m = re.exec(run.text))) {
            const s = run.text;
            const near = s.slice(Math.max(0, m.index - 12), m.index + m[0].length + 40);
            const hit = { term, loc: page.lines(run.offset), context: short(s.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).replace(/\s+/g, " ").trim(), 80) };
            if (LITERAL_SENSE.some((l) => l.test(near))) literal.push({ page, ...hit });
            else bans.push(hit);
          }
        }
        // An emoji leading a text run ("🚀 Launch") or standing alone is an icon.
        const trimmed = run.text.trim();
        const lead = [...trimmed].slice(0, 2).join("");
        const rest = trimmed.replace(new RegExp(EMOJI.source, "gu"), "").trim();
        if (EMOJI.test(lead) || (EMOJI.test(trimmed) && [...rest].length <= 2)) {
          emojis.push({ loc: page.lines(run.offset), context: short(trimmed, 40) });
        }
      }
      if (bans.length) banFails.push(...bans.map((b) => ({ page, ...b }))); else banPass++;
      if (emojis.length) emojiFails.push(...emojis.map((e) => ({ page, ...e }))); else emojiPass++;
    }
    results.banlist = {
      earned: share(banPass, pageTotal),
      summary: `${banPass} of ${pageTotal} pages are free of banned copy (${BANLIST.map(([t]) => `"${t}"`).join(", ")}); ${banFails.length} hit(s)${literal.length ? `; ${literal.length} literal technical use(s) not counted: ${literal.map((l) => `"${l.context}" ${l.page.route}`).join("; ")}` : ""}`,
      evidence: banFails.map((b) => `"${b.term}" ${b.page.route} — “${b.context}” (${b.page.label}:${b.loc.line})`),
    };
    results.emoji = {
      earned: share(emojiPass, pageTotal),
      summary: `${emojiPass} of ${pageTotal} pages use no emoji as iconography`,
      evidence: emojiFails.map((e) => `${e.page.route} — “${e.context}” (${e.page.label}:${e.loc.line})`),
    };
  }

  return results;
}

/* --------------------------------------------------------------- rubric */

export const RUBRIC = [
  {
    id: "typography", label: "Typography", weight: 25,
    checks: [
      ["scale", "Display-to-body scale contrast ≥ 10:1 at 1440px", 8],
      ["tracking", "Negative tracking on display type", 4],
      ["mono", "Monospace face on metadata/labels", 5],
      ["inter", "Body face is not an unexamined Inter default", 2],
    ],
    manual: ["Optical alignment, rhythm and variable-font behaviour", 6],
  },
  {
    id: "composition", label: "Composition", weight: 25,
    checks: [
      ["cards", "No row of three identical cards", 6],
      ["centred", "Not centred-everything", 6],
      ["blobs", "No decorative gradient blobs", 5],
      ["borders", "No uniform 1px gray borders", 3],
    ],
    manual: ["Asymmetry (60/40, 70/30), off-centre heroes, whitespace", 5],
  },
  {
    id: "motion", label: "Motion", weight: 20,
    checks: [
      ["reduced", "prefers-reduced-motion honoured", 5],
      ["motionProps", "Transitions animate transform/opacity only", 5],
      ["transitionAll", "No `transition: all`", 3],
      ["easing", "No bare ease/linear", 3],
    ],
    manual: ["Fast-in/slow-out feel, hover 0.2–0.4s, stagger, page transitions, 60fps", 4],
  },
  {
    id: "color", label: "Color", weight: 15,
    checks: [
      ["glass", "No glassmorphism (decorative backdrop-filter)", 5],
    ],
    manual: ["Palette point of view, contrast, one lead signal used with discipline", 10],
  },
  {
    id: "details", label: "Details", weight: 15,
    checks: [
      ["hoverFocus", "Hover AND focus-visible states on interactive elements", 5],
      ["selection", "Branded ::selection colour", 2],
      ["banlist", "Copy banlist", 3],
      ["emoji", "No emoji as iconography", 2],
    ],
    manual: ["Designed loading/empty/error states, physical button press/lift", 3],
  },
];

/** Identical evidence lines (one rule, several segments) print once with a count. */
function dedupe(lines) {
  const counts = new Map();
  for (const line of lines) counts.set(line, (counts.get(line) || 0) + 1);
  return [...counts].map(([line, n]) => (n > 1 ? `${line} ×${n}` : line));
}

export function score(results) {
  let earned = 0, heuristic = 0, manual = 0;
  const categories = RUBRIC.map((cat) => {
    const checks = cat.checks.map(([id, label, points]) => {
      const r = { ...results[id], evidence: dedupe(results[id].evidence) };
      const got = Math.max(0, Math.min(1, r.earned)) * points;
      earned += got;
      heuristic += points;
      return { id, label, points, got, ...r };
    });
    manual += cat.manual[1];
    return { ...cat, checks, got: checks.reduce((s, c) => s + c.got, 0), heuristicPoints: checks.reduce((s, c) => s + c.points, 0) };
  });
  const total = heuristic ? (earned / heuristic) * 10 : 0;
  return { categories, earned, heuristic, manual, total, floor: earned / 10, ceiling: (earned + manual) / 10 };
}

/* ------------------------------------------------------------------ CLI */

async function main() {
  const argv = process.argv.slice(2);
  const distArg = argv.indexOf("--dist");
  const DIST = distArg >= 0
    ? resolve(process.cwd(), argv[distArg + 1] || "")
    : fileURLToPath(new URL("../dist/", import.meta.url));
  const verbose = argv.includes("--verbose");
  const appRoot = fileURLToPath(new URL("../", import.meta.url));
  const label = (p) => relative(appRoot, p) || p;

  if (!existsSync(join(DIST, "index.html"))) {
    // A taste gate that passes because nothing was built would be a silent 10.
    console.error(`FAIL premium — no built site at ${label(DIST)}; run npm run build first.`);
    process.exit(1);
  }

  const site = await loadSite(DIST, label);
  if (!site.pages.length) {
    console.error(`FAIL premium — ${label(DIST)} has no indexable pages to score.`);
    process.exit(1);
  }
  const s = score(runChecks(site));
  const sheetCount = new Set(site.pages.flatMap((p) => p.sheets.filter((x) => !x.inline).map((x) => x.file))).size;
  const limit = verbose ? Infinity : 6;

  console.log(`premium — taste gate, Little Fight Premium & AEO Standard Part 3 (rule 15)`);
  console.log(`  Scope: ${site.pages.length} indexable pages, ${sheetCount} linked stylesheets plus inline <style>; lengths resolved at ${VIEWPORT.w}×${VIEWPORT.h}.`);
  console.log(`  Heuristic coverage: ${s.heuristic} of 100 rubric points (${s.heuristic}%). The other ${s.manual} points need manual review and are not in the score.`);
  if (site.missing.length) console.log(`  Unresolved stylesheet links: ${site.missing.join(", ")}`);
  for (const cat of s.categories) {
    console.log(`\n${cat.label} (${cat.weight}): ${cat.got.toFixed(1)} / ${cat.heuristicPoints} heuristic, ${cat.manual[1]} manual`);
    for (const c of cat.checks) {
      const mark = c.got >= c.points - 1e-9 ? "PASS" : c.got <= 1e-9 ? "FAIL" : "PART";
      console.log(`  ${mark} ${c.got.toFixed(2)}/${c.points}  ${c.label} — ${c.summary}`);
      if (c.got < c.points - 1e-9) {
        for (const line of c.evidence.slice(0, limit)) console.log(`         ${line}`);
        if (c.evidence.length > limit) console.log(`         … ${c.evidence.length - limit} more (run with --verbose)`);
      }
    }
    console.log(`  NEEDS MANUAL REVIEW (${cat.manual[1]} pts, not scored): ${cat.manual[0]}`);
  }

  console.log(`\nHeuristic score: ${s.total.toFixed(1)} / 10 (${s.earned.toFixed(1)} of ${s.heuristic} heuristic points). Gate: ${THRESHOLD.toFixed(1)}.`);
  console.log(`With manual review the full-rubric score would fall between ${s.floor.toFixed(1)} (every manual item fails) and ${s.ceiling.toFixed(1)} (every manual item passes); the gate uses the heuristic score only.`);

  if (s.total < THRESHOLD) {
    console.error(`FAIL premium — heuristic score ${s.total.toFixed(1)} is below ${THRESHOLD.toFixed(1)}. Fix the deductions above; do not lower the threshold.`);
    process.exit(1);
  }
  console.log(`PASS premium — heuristic score ${s.total.toFixed(1)} meets ${THRESHOLD.toFixed(1)}; ${s.manual} manual-review points still need a jury before release.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
