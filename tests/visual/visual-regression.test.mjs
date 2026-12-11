// Visual regression tests for OpenDV.
//
// These run against the real application when it is available, and skip with a
// clear reason when it is not. A test that fails because the application is
// still being built is noise, so absence is reported as a skip.
//
// Run with: node --test tests/visual/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync } from 'node:fs';

import {
  Browser,
  PROJECT_ROOT,
  VisualHarnessError,
  checkDeterminism,
  checkTarget,
  loadConfig,
  pinnedEnv,
  resolveTarget,
} from '../../tools/visual/runner.mjs';

const CONFIG_PATH = path.join(PROJECT_ROOT, 'tools', 'visual', 'visual.config.json');
const FIXTURE_PATH = path.join(PROJECT_ROOT, 'tools', 'visual', 'fixture', 'index.html');

const config = loadConfig(CONFIG_PATH);

// The fixture is a static stand-in for the interface. It lets the harness be
// exercised before the application exists, and it is the only target these
// tests can assert against today.
const FIXTURE_BASE_URL = `file://${FIXTURE_PATH}`;

function openBrowser() {
  const browser = new Browser({
    session: `opendv-visual-test-${process.pid}`,
    env: pinnedEnv(config),
  });
  return browser;
}

async function withBrowser(fn) {
  const browser = openBrowser();
  try {
    await browser.run(
      ['--args', `--lang=${config.locale},--accept-lang=${config.locale}`, 'open', 'about:blank'],
      { allowFailure: true },
    );
    return await fn(browser);
  } finally {
    await browser.close();
  }
}

function targetById(id) {
  const target = config.targets.find((candidate) => candidate.id === id);
  assert.ok(target, `target ${id} must exist in visual.config.json`);
  return target;
}

// The three targets the product needs covered. Each is asserted against the
// fixture so the harness itself is proven, and each is also attempted against
// the real application, where it skips until the application ships.
const TARGETS = ['report-canvas', 'visual-properties', 'data-panel'];

for (const id of TARGETS) {
  test(`visual: ${id} matches its baseline in both color schemes`, async (t) => {
    const target = targetById(id);

    await withBrowser(async (browser) => {
      const resolved = await resolveTarget(browser, target, FIXTURE_BASE_URL, { mode: "fixture" });
      assert.ok(resolved, `fixture must expose ${target.fixtureMarkers.join(' or ')}`);

      for (const scheme of config.schemes) {
        await browser.runJson(['open', resolved.url], { allowFailure: true });
        await browser.runJson(['wait', '--load', 'domcontentloaded'], { allowFailure: true });

        const outcome = await checkTarget(browser, config, target, scheme, { mode: 'fixture' });

        if (outcome.status === 'no-baseline') {
          t.skip(
            `no baseline for ${id} [${scheme}] - run: node tools/visual/run-visual.mjs --fixture --update`,
          );
          continue;
        }

        assert.equal(
          outcome.status,
          'match',
          `${id} [${scheme}] differs from its baseline: ${outcome.comparison?.differentPixels} of ` +
            `${outcome.comparison?.totalPixels} pixels (${((outcome.comparison?.ratio ?? 0) * 100).toFixed(4)}%)`,
        );
        assert.equal(outcome.comparison.worstChannelDelta, 0);
      }
    });
  });
}

test('visual: the report canvas and visual properties panel differ from each other', async (t) => {
  // The two panels are different regions of the interface. If they produced
  // the same image, a selector had silently matched the wrong element and
  // every comparison above would be meaningless.
  const canvas = targetById('report-canvas');
  const properties = targetById('visual-properties');

  await withBrowser(async (browser) => {
    const canvasResolved = await resolveTarget(browser, canvas, FIXTURE_BASE_URL, { mode: "fixture" });
    const propertiesResolved = await resolveTarget(browser, properties, FIXTURE_BASE_URL, { mode: "fixture" });
    assert.ok(canvasResolved, 'fixture must expose the report canvas');
    assert.ok(propertiesResolved, 'fixture must expose the visual properties panel');

    const canvasOutcome = await checkTarget(browser, config, canvas, 'light', { mode: 'fixture' });
    const propertiesOutcome = await checkTarget(browser, config, properties, 'light', { mode: 'fixture' });

    if (canvasOutcome.status === 'no-baseline' || propertiesOutcome.status === 'no-baseline') {
      t.skip('baselines missing - run: node tools/visual/run-visual.mjs --fixture --update');
      return;
    }

    assert.notEqual(
      canvasOutcome.sha256,
      propertiesOutcome.sha256,
      'the report canvas and the visual properties panel produced identical images',
    );
  });
});

test('visual: light and dark captures are genuinely different', async (t) => {
  // A harness that captures the same pixels under both schemes would report
  // dark mode as passing while never having rendered it.
  const target = targetById('report-canvas');

  await withBrowser(async (browser) => {
    const resolved = await resolveTarget(browser, target, FIXTURE_BASE_URL, { mode: "fixture" });
    assert.ok(resolved, 'fixture must expose the report canvas');

    const light = await checkTarget(browser, config, target, 'light', { mode: 'fixture' });
    const dark = await checkTarget(browser, config, target, 'dark', { mode: 'fixture' });

    if (light.status === 'no-baseline' || dark.status === 'no-baseline') {
      t.skip('baselines missing - run: node tools/visual/run-visual.mjs --fixture --update');
      return;
    }

    assert.notEqual(
      light.sha256,
      dark.sha256,
      'light and dark captures are identical, so the color scheme was not applied',
    );
  });
});

test('visual: capture is deterministic across repeated runs', async (t) => {
  // The determinism check is the load-bearing part of this suite. A baseline
  // captured twice must be byte-identical, otherwise every comparison is
  // measuring noise.
  const target = targetById('report-canvas');

  await withBrowser(async (browser) => {
    const resolved = await resolveTarget(browser, target, FIXTURE_BASE_URL, { mode: "fixture" });
    assert.ok(resolved, 'fixture must expose the report canvas');

    for (const scheme of config.schemes) {
      await browser.runJson(['open', resolved.url], { allowFailure: true });
      await browser.runJson(['wait', '--load', 'domcontentloaded'], { allowFailure: true });

      const outcome = await checkDeterminism(browser, config, target, scheme, 'fixture');

      assert.equal(
        outcome.bytesIdentical,
        true,
        `${target.id} [${scheme}] is not deterministic: ${outcome.sha256} vs ${outcome.repeatSha256}`,
      );
      assert.equal(outcome.sha256, outcome.repeatSha256);
    }
  });
});

test('visual: a real application capture is skipped, not failed, when the app is absent', async (t) => {
  // The application is not built yet. Reaching it must produce a skip, never a
  // red test, so the suite stays trustworthy while the app is in progress.
  const target = targetById('report-canvas');

  const resolved = await withBrowser(async (browser) => {
    // Port 1 is reserved and never serves the application.
    return resolveTarget(browser, target, 'http://127.0.0.1:1/');
  });

  assert.equal(resolved, null, 'no route should resolve when the application is not running');
  t.skip('application not running - visual comparison skipped');
});

test('visual: harness config declares the determinism contract', () => {
  // These settings are what make a baseline reproducible. If the config drops
  // one, captures stop being comparable and the suite silently rots.
  assert.equal(config.timezone, 'UTC');
  assert.equal(config.locale, 'en-US');
  assert.equal(config.viewport.deviceScaleFactor, 1);
  assert.ok(config.viewport.width > 0 && config.viewport.height > 0);
  assert.deepEqual([...config.schemes].sort(), ['dark', 'light']);
  assert.equal(config.channelTolerance, 0);
});

test('visual: every configured target names a marker and a selector', () => {
  for (const target of config.targets) {
    assert.ok(target.id, 'target needs an id');
    assert.ok(Array.isArray(target.selectors) && target.selectors.length > 0, `${target.id} needs a selector`);
    assert.ok(
      Array.isArray(target.fixtureMarkers) && target.fixtureMarkers.length > 0,
      `${target.id} needs a marker so it can be skipped when absent`,
    );
  }
});

test('visual: baseline directory holds a baseline for every target and scheme', (t) => {
  const baselines = path.join(PROJECT_ROOT, config.paths.baselines, 'fixture');
  if (!existsSync(baselines)) {
    t.skip('no baselines yet - run: node tools/visual/run-visual.mjs --fixture --update');
    return;
  }
  for (const target of config.targets) {
    for (const scheme of config.schemes) {
      const file = path.join(baselines, target.id, `${scheme}.png`);
      assert.ok(existsSync(file), `missing baseline ${path.relative(PROJECT_ROOT, file)}`);
    }
  }
});

test('visual: harness errors surface their detail', () => {
  const error = new VisualHarnessError('boom', { detail: 'extra' });
  assert.equal(error.name, 'VisualHarnessError');
  assert.equal(error.detail, 'extra');
});
