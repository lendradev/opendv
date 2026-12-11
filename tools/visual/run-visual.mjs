#!/usr/bin/env node
// Visual regression runner for OpenDV.
//
// Usage:
//   node tools/visual/run-visual.mjs                     compare against baselines
//   node tools/visual/run-visual.mjs --update            regenerate baselines (deliberate)
//   node tools/visual/run-visual.mjs --determinism       check capture stability only
//   node tools/visual/run-visual.mjs --target report-canvas
//   node tools/visual/run-visual.mjs --fixture           run against the local fixture
//
// Baselines live in visual-regression/baselines/<target>/<scheme>.png.
// Baselines are only written when --update is passed.

import path from 'node:path';
import { rm } from 'node:fs/promises';

import {
  Browser,
  PROJECT_ROOT,
  VisualHarnessError,
  actualPath,
  checkDeterminism,
  checkTarget,
  loadConfig,
  pinnedEnv,
  resolveTarget,
} from './runner.mjs';

const CONFIG_PATH = path.join(PROJECT_ROOT, 'tools', 'visual', 'visual.config.json');
const FIXTURE_PATH = path.join(PROJECT_ROOT, 'tools', 'visual', 'fixture', 'index.html');

function parseArgs(argv) {
  const options = {
    update: false,
    determinism: false,
    fixture: false,
    target: null,
    keepArtifacts: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--update') options.update = true;
    else if (arg === '--determinism') options.determinism = true;
    else if (arg === '--fixture') options.fixture = true;
    else if (arg === '--no-artifacts') options.keepArtifacts = false;
    else if (arg === '--target') {
      i += 1;
      options.target = argv[i] ?? null;
    } else if (arg.startsWith('--target=')) options.target = arg.slice('--target='.length);
    else throw new VisualHarnessError(`Unknown argument: ${arg}`);
  }
  return options;
}

function formatComparison(comparison) {
  if (comparison.dimensionMismatch) {
    const { baseline, actual } = comparison.dimensionMismatch;
    return `SIZE MISMATCH baseline ${baseline.width}x${baseline.height} vs actual ${actual.width}x${actual.height}`;
  }
  if (comparison.match) {
    return `match (${comparison.totalPixels} pixels identical)`;
  }
  return `DIFF ${comparison.differentPixels}/${comparison.totalPixels} pixels (${(comparison.ratio * 100).toFixed(4)}%), worst channel delta ${comparison.worstChannelDelta}`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const config = loadConfig(CONFIG_PATH);
  const captureMode = options.fixture ? 'fixture' : 'app';
  const baseUrl = options.fixture ? `file://${FIXTURE_PATH}` : config.baseUrl;

  const targets = options.target
    ? config.targets.filter((target) => target.id === options.target)
    : config.targets;

  if (targets.length === 0) {
    throw new VisualHarnessError(`No target matches --target=${options.target}`);
  }

  const session = `opendv-visual-${process.pid}`;
  const browser = new Browser({ session, env: pinnedEnv(config) });

  const report = { mode: 'compare', results: [], skipped: [], failures: [] };
  if (options.update) report.mode = 'update';
  else if (options.determinism) report.mode = 'determinism';

  try {
    await browser.run(
      ['--args', `--lang=${config.locale},--accept-lang=${config.locale}`, 'open', 'about:blank'],
      { allowFailure: true },
    );

    for (const target of targets) {
      const resolved = await resolveTarget(browser, target, baseUrl, { mode: captureMode });

      if (!resolved) {
        const reason = `no route exposed ${target.fixtureMarkers?.join(' or ') ?? target.selectors.join(' or ')}`;
        report.skipped.push({ target: target.id, reason });
        console.log(`SKIP  ${target.id} - ${reason}`);
        continue;
      }

      for (const scheme of config.schemes) {
        // Re-open the resolved route so each scheme starts from the same
        // document, then re-apply the capture contract.
        await browser.runJson(['open', resolved.url], { allowFailure: true });
        await browser.runJson(['wait', '--load', 'domcontentloaded'], { allowFailure: true });

        if (options.determinism) {
          let outcome;
          try {
            outcome = await checkDeterminism(browser, config, target, scheme, captureMode);
          } catch (error) {
            report.failures.push({ target: target.id, scheme, error: error.message });
            console.log(`FAIL  ${target.id} [${scheme}] - capture failed: ${error.message}`);
            continue;
          }
          report.results.push({ target: target.id, scheme, ...outcome });
          console.log(
            `DET   ${target.id} [${scheme}] repeat=${outcome.bytesIdentical ? 'byte-identical' : 'DIFFERS'} sha256=${outcome.sha256.slice(0, 12)}`,
          );
          if (!outcome.bytesIdentical) {
            report.failures.push({
              target: target.id,
              scheme,
              error: `repeat capture differs: ${outcome.sha256} vs ${outcome.repeatSha256}`,
            });
          }
          continue;
        }

        let outcome;
        try {
          outcome = await checkTarget(browser, config, target, scheme, { update: options.update, mode: captureMode });
        } catch (error) {
          report.failures.push({ target: target.id, scheme, error: error.message });
          console.log(`FAIL  ${target.id} [${scheme}] - capture failed: ${error.message}`);
          continue;
        }

        if (outcome.status === 'written') {
          report.results.push({ target: target.id, scheme, ...outcome });
          console.log(`WRITE ${target.id} [${scheme}] -> ${path.relative(PROJECT_ROOT, outcome.baseline)}`);
        } else if (outcome.status === 'match') {
          report.results.push({ target: target.id, scheme, ...outcome });
          console.log(`PASS  ${target.id} [${scheme}] ${formatComparison(outcome.comparison)}`);
        } else if (outcome.status === 'no-baseline') {
          report.failures.push({
            target: target.id,
            scheme,
            error: 'no baseline - run with --update to create it',
          });
          console.log(`FAIL  ${target.id} [${scheme}] - no baseline (run with --update)`);
        } else {
          report.failures.push({ target: target.id, scheme, error: 'pixels differ', ...outcome });
          console.log(`FAIL  ${target.id} [${scheme}] ${formatComparison(outcome.comparison)}`);
          console.log(`      diff image: ${path.relative(PROJECT_ROOT, outcome.diff)}`);
        }
      }
    }
  } finally {
    await browser.close();
  }

  console.log('');
  console.log(
    `mode=${report.mode} compared=${report.results.length} skipped=${report.skipped.length} failed=${report.failures.length}`,
  );

  if (!options.keepArtifacts) {
    for (const target of config.targets) {
      for (const scheme of config.schemes) {
        await rm(actualPath(config, target.id, scheme, captureMode), { force: true });
      }
    }
  }

  if (report.failures.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof VisualHarnessError ? error.message : error);
  if (error.detail) console.error(error.detail);
  process.exitCode = 1;
});
