// Loads TypeScript modules from a Node test run.
//
// Node strips the types itself; the only thing missing is that the project's
// TypeScript files import each other without a file extension, which Node's
// resolver does not do on its own. The hook adds the extension and leaves
// every other resolution alone.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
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
