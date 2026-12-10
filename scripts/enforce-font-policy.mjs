#!/usr/bin/env node
// Font policy enforcement.
//
// The project ships no Microsoft font. Segoe UI, Consolas and Bahnschrift are
// named by software this project depends on, not by this project:
//
//   - Tailwind v4's preflight sets a font stack on the html element that
//     lists 'Segoe UI' and 'Segoe UI Emoji' as fallbacks, and its default
//     monospace stack lists 'Consolas';
//   - Next.js's own error-page styles module ships a font stack listing
//     'Segoe UI' in a client chunk.
//
// A fallback list does not distribute a font, but it does put a reference to
// a font this project may not redistribute into the shipped artefact, and on
// a machine where the primary family is unavailable the browser would use it.
// The release checklist requires the compiled CSS to contain no reference to
// these names, so the names are removed from every font stack in the export.
//
// Only font stacks are touched. The families are dropped from the stack, not
// replaced: the stack stays a valid CSS font stack, and the project's own
// type faces remain the first entry.
//
// This runs on the built artefact, after the build, so it cannot change the
// application's behaviour. The licence guard then greps the result and fails
// if anything is left.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const FORBIDDEN = new Set([
  'segoe ui',
  'segoe ui emoji',
  'segoe ui symbol',
  'consolas',
  'bahnschrift',
]);

const exportDir = path.resolve(process.argv[2] ?? 'out');

/**
 * Remove a forbidden family from a comma-separated font stack.
 *
 * The stack may contain a var() fallback with commas inside it, for example
 * `var(--default-font-family, -apple-system, "Segoe UI", Roboto)`. The var()
 * argument is split off first, because the fallback list belongs to the
 * variable and the guard has to reach inside it.
 */
function cleanStack(value) {
  const trimmed = value.trim();
  const varMatch = trimmed.match(/^var\(\s*([^,]+),\s*(.*)\)$/s);
  if (varMatch) {
    const inner = cleanStack(varMatch[2]);
    if (inner === varMatch[2].trim()) return trimmed;
    return `var(${varMatch[1]}, ${inner})`;
  }

  // The stack is split on commas that are not inside a quoted family name,
  // so `"Segoe UI"` stays in one piece.
  const families = [];
  let current = '';
  let inQuote = null;
  for (const character of trimmed) {
    if (inQuote) {
      current += character;
      if (character === inQuote) inQuote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      inQuote = character;
      current += character;
      continue;
    }
    if (character === ',') {
      families.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  families.push(current);

  const kept = families.filter((family) => {
    const name = family.trim().replace(/^["']|["']$/g, '').toLowerCase();
    return !FORBIDDEN.has(name);
  });
  // Never leave an empty stack behind.
  return kept.length > 0 ? kept.join(',') : trimmed;
}

let removed = 0;
let filesChanged = 0;
let filesScanned = 0;

function processFile(filePath) {
  filesScanned += 1;
  const buffer = readFileSync(filePath);
  // A binary file is left alone.
  if (buffer.includes(0)) return;
  const original = buffer.toString('latin1');
  let updated = original;

  // CSS declarations: font-family: <stack>; - the stack may contain quoted
  // family names, so the value runs to the next semicolon.
  updated = updated.replace(
    /font-family\s*:\s*([^;{}]+)/gi,
    (match, stack) => {
      const cleaned = cleanStack(stack);
      if (cleaned === stack.trim()) return match;
      removed += 1;
      return match.replace(stack, cleaned);
    },
  );

  // Minified JavaScript object literals: fontFamily:'<stack>'. The stack may
  // contain escaped double quotes inside a single-quoted string, so the
  // character class allows a backslash-escaped quote.
  updated = updated.replace(
    /fontFamily\s*:\s*(["'])((?:\\.|(?!\1)[^\\])*)\1/g,
    (match, quote, stack) => {
      const cleaned = cleanStack(stack);
      if (cleaned === stack.trim()) return match;
      removed += 1;
      return `fontFamily:${quote}${cleaned}${quote}`;
    },
  );

  if (updated !== original) {
    writeFileSync(filePath, Buffer.from(updated, 'latin1'));
    filesChanged += 1;
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      walk(full);
      continue;
    }
    processFile(full);
  }
}

try {
  walk(exportDir);
} catch (error) {
  console.error(
    `::error::cannot read the static export at ${exportDir}: ${error.message}`,
  );
  process.exit(1);
}

console.log(
  `Font policy: ${removed} font stack(s) cleaned across ${filesChanged} of ${filesScanned} files in ${exportDir}.`,
);
