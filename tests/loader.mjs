// Loads TypeScript modules from a Node test run.
//
// Node strips the types itself; what is missing is resolution. The project's
// TypeScript files import each other without a file extension, and they use
// the "@/" alias for the source tree. Both are handled here, and every other
// resolution is left alone.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The directories the "@/" alias points at, in the order they are tried. */
const ALIAS_ROOTS = [join(ROOT, 'src'), ROOT];

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const rest = specifier.slice(2);
      for (const base of ALIAS_ROOTS) {
        for (const suffix of ['', '.ts', '.tsx', '/index.ts']) {
          const candidate = join(base, rest) + suffix;
          if (existsSync(candidate)) {
            return nextResolve(candidate, context);
          }
        }
      }
    }

    if (specifier.startsWith('.') && !/\.[cm]?[jt]s$/.test(specifier)) {
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        return nextResolve(specifier, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
