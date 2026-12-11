// Reusable pieces of the visual harness, shared by the CLI runner
// (tools/visual/run-visual.mjs) and the test files (tests/visual/).

import { existsSync } from 'node:fs';
import { copyFile, readFile, rm } from 'node:fs/promises';

import {
  Browser,
  PROJECT_ROOT,
  VisualHarnessError,
  actualPath,
  baselinePath,
  capture,
  comparePng,
  ensureDir,
  loadConfig,
  pinnedEnv,
  writeDiffImage,
} from './harness.mjs';

export { Browser, PROJECT_ROOT, VisualHarnessError, loadConfig, pinnedEnv, actualPath, baselinePath };

// A file:// base serves every route from one document, so the route list
// collapses to the base URL itself.
function candidateUrls(target, baseUrl) {
  if (baseUrl.startsWith('file:')) return [baseUrl];
  return [...target.routes.map((route) => new URL(route, baseUrl).href), baseUrl];
}

// Finds the first route whose page exposes the target's marker element.
// Returns null when the target is not present, which the caller reports as a
// skip rather than a failure.
export async function resolveTarget(browser, target, baseUrl, { mode = 'app' } = {}) {
  // The application exposes the target through its own selectors, and the
  // static fixture through the markers it was built with. The two are
  // different elements, so the mode decides which set is looked for.
  const markers = mode === 'fixture' ? (target.fixtureMarkers ?? []) : (target.selectors ?? []);
  for (const url of candidateUrls(target, baseUrl)) {
    const opened = await browser.runJson(['open', url], { allowFailure: true });
    if (!opened.success) continue;

    const loaded = await browser.runJson(['wait', '--load', 'domcontentloaded'], { allowFailure: true });
    if (!loaded.success) continue;

    // The target may only appear once the application is put into a state -
    // the data panel is on screen only after the Data tab is selected - so
    // the setup steps run before the marker is looked for.
    if (mode === 'app') {
      for (const step of target.setup ?? []) {
        await browser.runJson(step, { allowFailure: true });
      }
    }

    for (const marker of markers) {
      const found = await browser.runJson(['get', 'count', marker], { allowFailure: true });
      const count = found.success ? (found.data?.count ?? 0) : 0;
      if (count > 0) return { url, marker };
    }
  }
  return null;
}

// Captures one target in one scheme and compares it with the baseline.
//
// status:
//   'match'      - captured and identical to the baseline
//   'diff'       - captured and different; the diff image path is returned
//   'no-baseline'- captured, but no baseline exists yet
//   'error'      - the capture itself failed
export async function checkTarget(browser, config, target, scheme, { update = false, mode = 'app' } = {}) {
  const baseline = baselinePath(config, target.id, scheme, mode);
  const actual = actualPath(config, target.id, scheme, mode);

  if (update) {
    const captured = await capture(browser, config, target, scheme, actual, mode);
    await ensureDir(baseline);
    await copyFile(actual, baseline);
    return { status: 'written', baseline, actual, sha256: captured.sha256 };
  }

  const captured = await capture(browser, config, target, scheme, actual, mode);

  if (!existsSync(baseline)) {
    return { status: 'no-baseline', baseline, actual, sha256: captured.sha256 };
  }

  const comparison = comparePng(await readFile(baseline), await readFile(actual), {
    channelTolerance: config.channelTolerance ?? 0,
  });

  if (comparison.match) {
    return { status: 'match', baseline, actual, comparison, sha256: captured.sha256 };
  }

  const diff = await writeDiffImage(config, target.id, scheme, await readFile(baseline), await readFile(actual), mode);
  return { status: 'diff', baseline, actual, diff, comparison, sha256: captured.sha256 };
}

// Captures the same target twice in a row and reports whether the two files
// are byte-identical.
export async function checkDeterminism(browser, config, target, scheme, mode = 'app') {
  const baseline = baselinePath(config, target.id, scheme, mode);
  const actual = actualPath(config, target.id, scheme, mode);
  const repeat = actual.replace(/\.png$/, '.repeat.png');

  const first = await capture(browser, config, target, scheme, actual, mode);
  const second = await capture(browser, config, target, scheme, repeat, mode);

  let againstBaseline = null;
  if (existsSync(baseline)) {
    againstBaseline = comparePng(await readFile(baseline), await readFile(repeat));
  }

  await rm(repeat, { force: true });

  return {
    status: first.sha256 === second.sha256 ? 'stable' : 'unstable',
    sha256: first.sha256,
    repeatSha256: second.sha256,
    bytesIdentical: first.sha256 === second.sha256,
    againstBaseline,
  };
}

// Opens a browser configured for reproducible captures.
export async function openVisualBrowser(config, session) {
  const browser = new Browser({ session, env: pinnedEnv(config) });
  await browser.run(['--args', `--lang=${config.locale},--accept-lang=${config.locale}`, 'open', 'about:blank'], {
    allowFailure: true,
  });
  return browser;
}
