#!/usr/bin/env node
// lint:design — DESIGN.md's hard rules as code. Plain Node, no deps.
// Exits 1 and prints file:line [rule] for every violation.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DIRS = ["src/app", "src/components"];
const EXT = /\.(tsx?|jsx?|css)$/;

const allow = JSON.parse(fs.readFileSync(path.join(ROOT, "design-lint.allow.json"), "utf8")).allow;
const globRe = (g) =>
  new RegExp("^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*") + "$");
const allowed = (file, rule) =>
  allow.some((a) => globRe(a.glob).test(file) && (!a.rules || a.rules.includes(rule)));

const RULES = [
  {
    id: "raw-colour",
    test: (line, file) => file !== "src/app/globals.css" && /#[0-9a-f]{3,8}\b|rgba?\(|hsl\(|oklch\(/i.test(line),
    why: "raw colour outside tokens: use a --ce-* token",
  },
  {
    id: "hue-class",
    test: (line) =>
      /\b(bg|text|border|ring|from|via|to|fill|stroke|outline|decoration)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|zinc|slate|stone)-/i.test(line),
    why: "hue/zinc colour class: UI chrome is neutral --ce-* only",
  },
  {
    id: "gradient",
    test: (line, file, ctx) => /gradient/i.test(line) && !ctx.inHatch,
    why: "gradient: only .ce-hatch may use gradient syntax",
  },
  {
    id: "shadow-blur",
    test: (line) => /\bshadow-(?!none)|drop-shadow|\bblur|backdrop-/i.test(line),
    why: "shadow/glow/blur/glass are banned",
  },
  {
    id: "radius",
    test: (line) =>
      /rounded-(2xl|3xl)\b|border-radius:\s*(1[3-9]|[2-9]\d)px/i.test(line) ||
      (/\brounded-full\b/.test(line) && !/avatar/i.test(line)),
    why: "radius > 12px (rounded-full only on avatars)",
  },
];

// Contrast is per class string: ink-3 text on surface-2/3 in the same string.
const CONTRAST = /text-ce-ink-3(?![\w-])/;
const LIGHT_BG = /bg-ce-surface-[23](?![\w-])/;
const STRINGS = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/g;

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (EXT.test(e.name)) yield p;
  }
}

const problems = [];
for (const d of DIRS) {
  for (const abs of walk(path.join(ROOT, d))) {
    const file = path.relative(ROOT, abs).split(path.sep).join("/");
    const src = fs.readFileSync(abs, "utf8");
    const lines = src.split("\n");
    const ctx = { inHatch: false };
    lines.forEach((line, i) => {
      if (/\.ce-hatch\s*\{/.test(line)) ctx.inHatch = true;
      for (const r of RULES) {
        if (r.test(line, file, ctx) && !allowed(file, r.id)) problems.push(`${file}:${i + 1} [${r.id}] ${r.why}`);
      }
      if (ctx.inHatch && /^\s*\}/.test(line)) ctx.inHatch = false;
    });
    if (!allowed(file, "contrast")) {
      for (const m of src.matchAll(STRINGS)) {
        if (CONTRAST.test(m[0]) && LIGHT_BG.test(m[0])) {
          const ln = src.slice(0, m.index).split("\n").length;
          problems.push(`${file}:${ln} [contrast] ink-3 text on surface-2/3: use ink-2`);
        }
      }
    }
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\nlint:design: ${problems.length} violation(s). See DESIGN.md.`);
  process.exit(1);
}
console.log("lint:design: clean");
