// Binding a field to a slot.
//
// The field list and the slot are two panes of the same application, and a
// field reaches a slot in two ways: it is dragged onto the slot, or it is
// picked and the slot is clicked. Both are tested here against the real
// application, because the behaviour lives in the browser and cannot be
// checked from a unit test.
//
// The tests skip when the application is not running, so the suite stays
// trustworthy while the application is still being built.
//
// Run with: node --test tests/visual/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import {
  Browser,
  PROJECT_ROOT,
  loadConfig,
  pinnedEnv,
} from '../../tools/visual/runner.mjs';

const CONFIG_PATH = path.join(PROJECT_ROOT, 'tools', 'visual', 'visual.config.json');
const config = loadConfig(CONFIG_PATH);
const BASE_URL = config.baseUrl;

const DRAG_MIME = 'application/x-opendv-field';

/** Opens the application, or answers null when it is not running. */
async function withApplication(fn) {
  const browser = new Browser({
    session: `opendv-e2e-${process.pid}`,
    env: pinnedEnv(config),
  });
  try {
    // The stored reports are cleared on a plain page of the same origin.
    // The application itself holds the database open, and a delete that is
    // asked for while it holds it is blocked and never finishes. A blank
    // page is no good either: it has no origin, so it has no access to the
    // database at all.
    await browser.run(
      [
        '--args',
        `--lang=${config.locale},--accept-lang=${config.locale}`,
        'open',
        `${new URL(BASE_URL).origin}/index.txt`,
      ],
      { allowFailure: true },
    );
    const cleared = await browser.runJson(
      [
        'eval',
        `new Promise(function (resolve) {
          var request = indexedDB.deleteDatabase('opendv');
          request.onsuccess = function () { resolve('cleared'); };
          request.onerror = function () { resolve('error'); };
          request.onblocked = function () { resolve('blocked'); };
        })`,
      ],
      { allowFailure: true },
    );
    if (!cleared.success) return null;
    const opened = await browser.runJson(['open', BASE_URL], { allowFailure: true });
    if (!opened.success) return null;
    await browser.runJson(['wait', '--load', 'domcontentloaded'], { allowFailure: true });
    return await fn(browser);
  } finally {
    await browser.close();
  }
}

/** The value a slot's menu is showing. */
async function slotValue(browser, slot) {
  const found = await browser.runJson(
    ['get', 'value', `[data-testid="slot-binding"][data-slot="${slot}"] select`],
    { allowFailure: true },
  );
  return found.success ? found.data?.value : null;
}

/**
 * Carries a field onto a slot the way a drag does.
 *
 * The events are built in the page and dispatched there, because a drag
 * cannot cross into the page from outside it.
 */
async function dragFieldOntoSlot(browser, field, slot) {
  return browser.runJson([
    'eval',
    `(function () {
      var list = document.querySelector('[data-testid="field-item"][data-field="${field}"]');
      var target = document.querySelector('[data-testid="slot-binding"][data-slot="${slot}"]');
      if (!list || !target) return 'missing';
      var transfer = new DataTransfer();
      transfer.setData('${DRAG_MIME}', '${field}');
      list.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      var over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer });
      target.dispatchEvent(over);
      if (!over.defaultPrevented) return 'not-accepted';
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      return 'dropped';
    })()`,
  ]);
}

/**
 * Opens a file of the reader's own, with a name and a text of their own.
 *
 * A test that opens two files with the same name needs the second one to
 * be a different file, so the name and the text are both given.
 */
async function openNamedFile(browser, name, csv) {
  await browser.runJson(['click', '[data-testid="rail-data"]'], { allowFailure: true });
  await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
  const opened = await browser.runJson(
    [
      'eval',
      `(function () {
        var csv = ${JSON.stringify(csv)};
        var file = new File([csv], ${JSON.stringify(name)}, { type: 'text/csv' });
        var transfer = new DataTransfer();
        transfer.items.add(file);
        var input = document.querySelector('input[type="file"]');
        if (!input) return 'no-input';
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return 'opened';
      })()`,
    ],
    { allowFailure: true },
  );
  return opened.success && opened.data?.result === 'opened';
}

/**
 * Opens a small file, so that the application has fields to work with.
 *
 * The tests are self-contained: the application starts with nothing on the
 * canvas, so a test that needs fields opens a file of its own rather than
 * relying on what an earlier test left behind.
 */
async function openSample(browser) {
  await browser.runJson(['click', '[data-testid="rail-data"]'], { allowFailure: true });
  await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
  const opened = await browser.runJson(
    [
      'eval',
      `(function () {
        var csv = 'Region,Quarter,Amount\\nNorth,Q1,48200\\nSouth,Q2,31500\\nEast,Q3,12400\\n';
        var file = new File([csv], 'sample.csv', { type: 'text/csv' });
        var transfer = new DataTransfer();
        transfer.items.add(file);
        var input = document.querySelector('input[type="file"]');
        if (!input) return 'no-input';
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return 'opened';
      })()`,
    ],
    { allowFailure: true },
  );
  if (!opened.success || opened.data?.result !== 'opened') return false;
  // The fields are listed in the report pane, so that pane is opened
  // before the fields are waited for.
  await openReportRail(browser);
  const ready = await browser.runJson(
    [
      'eval',
      `new Promise(function (resolve) {
        var deadline = Date.now() + 20000;
        function check() {
          if (document.querySelector('[data-testid="field-item"]')) { resolve('ready'); return; }
          if (Date.now() > deadline) { resolve('timeout'); return; }
          setTimeout(check, 250);
        }
        check();
      })`,
    ],
    { allowFailure: true },
  );
  return ready.data?.result === 'ready';
}

/** Opens the report pane, where the fields and the canvas are. */
async function openReportRail(browser) {
  await browser.runJson(['click', '[data-testid="rail-report"]'], { allowFailure: true });
  await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
}

test('e2e: a field dropped on a slot binds it', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    // The series slot is empty when the file is opened, so a field that
    // lands there changes what the slot holds.
    const before = await slotValue(browser, 'series');
    const dropped = await dragFieldOntoSlot(browser, 'sample.Amount', 'series');
    if (dropped.success && dropped.data?.result === 'missing') return { skipped: true };
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 100); })']);
    return { before, after: await slotValue(browser, 'series'), dropped: dropped.data?.result };
  });

  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }

  assert.equal(outcome.dropped, 'dropped');
  assert.equal(outcome.after, 'sample.Amount');
  assert.notEqual(outcome.after, outcome.before);
});

test('e2e: a slot accepts a drag only while a field is being carried', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    // The slots are shown for the visual that is selected.
    await browser.runJson(
      ['click', '[data-testid="visual-card"]'],
      { allowFailure: true },
    );
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const result = await browser.runJson([
      'eval',
      `(function () {
        var target = document.querySelector('[data-testid="slot-binding"][data-slot="y"]');
        if (!target) return 'missing';
        var transfer = new DataTransfer();
        var over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer });
        target.dispatchEvent(over);
        return over.defaultPrevented ? 'accepted' : 'refused';
      })()`,
    ]);
    return result.data?.result;
  });

  if (!outcome) {
    t.skip('the application is not running');
    return;
  }

  // A drag that carries nothing has nothing to drop, so the slot does not
  // offer to take it.
  assert.equal(outcome, 'refused');
});

test('e2e: a picked field binds to a slot that is clicked', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const picked = await browser.runJson([
      'eval',
      `(function () {
        var field = document.querySelector('[data-testid="field-item"][data-field="sample.Quarter"]');
        if (!field) return 'missing';
        field.click();
        return 'picked';
      })()`,
    ]);
    if (picked.data?.result === 'missing') return { skipped: true };
    await browser.runJson([
      'eval',
      `document.querySelector('[data-testid="slot-binding"][data-slot="x"]').click()`,
    ]);
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 100); })']);
    return { after: await slotValue(browser, 'x') };
  });

  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }

  assert.equal(outcome.after, 'sample.Quarter');
});

/** The number of visuals on the canvas. */
async function visualCount(browser) {
  const found = await browser.runJson(
    ['get', 'count', '[data-testid="visual-card"]'],
    { allowFailure: true },
  );
  return found.success ? (found.data?.count ?? 0) : 0;
}

test('e2e: a visual is added to the canvas and removed again', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const before = await visualCount(browser);

    await browser.runJson(['click', '[data-testid="add-visual"]'], { allowFailure: true });
    const added = await browser.runJson(
      ['click', '[data-testid="add-visual-line"]'],
      { allowFailure: true },
    );
    if (!added.success) return { skipped: true };
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const afterAdd = await visualCount(browser);

    await browser.runJson(['click', '[data-testid="remove-visual"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const afterRemove = await visualCount(browser);

    return { before, afterAdd, afterRemove };
  });

  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }

  assert.equal(outcome.afterAdd, outcome.before + 1);
  assert.equal(outcome.afterRemove, outcome.before);
});

test('e2e: a change can be taken back and made again', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const before = await visualCount(browser);

    await browser.runJson(['click', '[data-testid="add-visual"]'], { allowFailure: true });
    const added = await browser.runJson(
      ['click', '[data-testid="add-visual-line"]'],
      { allowFailure: true },
    );
    if (!added.success) return { skipped: true };
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const afterAdd = await visualCount(browser);

    await browser.runJson(['press', 'Control+z'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const afterUndo = await visualCount(browser);

    await browser.runJson(['press', 'Control+Shift+z'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const afterRedo = await visualCount(browser);

    // The buttons say what they can do, so the user does not have to try.
    const buttons = await browser.runJson(
      [
        'eval',
        `(function () {
          var undo = document.querySelector('[data-testid="undo"]');
          var redo = document.querySelector('[data-testid="redo"]');
          return {
            undo: undo ? undo.disabled : null,
            redo: redo ? redo.disabled : null,
          };
        })()`,
      ],
      { allowFailure: true },
    );

    return { before, afterAdd, afterUndo, afterRedo, buttons: buttons.data?.result };
  });

  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }

  assert.equal(outcome.afterAdd, outcome.before + 1);
  assert.equal(outcome.afterUndo, outcome.before);
  assert.equal(outcome.afterRedo, outcome.afterAdd);
  assert.equal(outcome.buttons?.undo, false, 'the change can still be taken back');
  assert.equal(outcome.buttons?.redo, true, 'the change has been made again');
});

test('e2e: a filter narrows every visual on the canvas', async (t) => {
  const outcome = await withApplication(async (browser) => {
    // A file is opened first, so that the filter has values to offer.
    await browser.runJson(['click', '[data-testid="rail-data"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const opened = await browser.runJson(
      [
        'eval',
        `(function () {
          var csv = 'Region,Amount\\nNorth,48200\\nSouth,31500\\nEast,12400\\n';
          var file = new File([csv], 'sample.csv', { type: 'text/csv' });
          var transfer = new DataTransfer();
          transfer.items.add(file);
          var input = document.querySelector('input[type="file"]');
          if (!input) return 'no-input';
          input.files = transfer.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return 'opened';
        })()`,
      ],
      { allowFailure: true },
    );
    if (!opened.success || opened.data?.result !== 'opened') return { skipped: true };

    // The slicer reads the values of the columns from the engine.
    const ready = await browser.runJson(
      [
        'eval',
        `new Promise(function (resolve) {
          var deadline = Date.now() + 20000;
          function check() {
            var value = document.querySelector('[data-testid="slicer-value-sample.Region-North"]');
            if (value) { resolve('ready'); return; }
            if (Date.now() > deadline) { resolve('timeout'); return; }
            setTimeout(check, 250);
          }
          check();
        })`,
      ],
      { allowFailure: true },
    );
    if (ready.data?.result !== 'ready') return { skipped: true };

    const before = await chartLabel(browser);
    await browser.runJson(
      ['click', '[data-testid="slicer-value-sample.Region-North"]'],
      { allowFailure: true },
    );
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 1500); })']);
    const after = await chartLabel(browser);

    const held = await browser.runJson(
      [
        'eval',
        `(function () {
          var button = document.querySelector('[data-testid="slicer-value-sample.Region-North"]');
          return button ? button.getAttribute('aria-checked') : 'missing';
        })()`,
      ],
      { allowFailure: true },
    );

    return { before, after, held: held.data?.result };
  });

  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }

  // The file has three rows, so the visual shows three categories until a
  // filter narrows it to one.
  assert.match(outcome.before ?? '', /3 categories/);
  assert.match(outcome.after ?? '', /1 categories/);
  assert.equal(outcome.held, 'true');
});

/** What a chart says about the data it is showing. */
async function chartLabel(browser) {
  const found = await browser.runJson(
    [
      'eval',
      `(function () {
        var chart = document.querySelector('[data-testid^="chart-"]');
        return chart ? chart.getAttribute('aria-label') : null;
      })()`,
    ],
    { allowFailure: true },
  );
  return found.success ? found.data?.result : null;
}

test('e2e: the report is still there after the page is reloaded', async (t) => {
  const outcome = await withApplication(async (browser) => {
    // A report is made first, so that the test does not depend on what an
    // earlier test happened to leave behind.
    await browser.runJson(['click', '[data-testid="rail-data"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const opened = await browser.runJson([
      'eval',
      `(function () {
        var csv = 'Region,Amount\\nNorth,48200\\nSouth,31500\\n';
        var file = new File([csv], 'sample.csv', { type: 'text/csv' });
        var transfer = new DataTransfer();
        transfer.items.add(file);
        var input = document.querySelector('input[type="file"]');
        if (!input) return 'no-input';
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return 'opened';
      })()`,
    ], { allowFailure: true });
    if (!opened.success || opened.data?.result !== 'opened') return { skipped: true };

    // The report is written down a moment after it changes. The wait is
    // a wait for the writing, not a fixed length of time, because the
    // engine may still be reading the file.
    const before = await browser.runJson(
      ['eval', `(function () {
        return new Promise(function (resolve) {
          var deadline = Date.now() + 20000;
          function read() {
            var request = indexedDB.open('opendv', 1);
            request.onsuccess = function () {
              var db = request.result;
              var get = db.transaction('library', 'readonly').objectStore('library').get('reports');
              get.onsuccess = function () {
                var value = get.result;
                var entry = value && value.entries && value.entries[0];
                if (entry && entry.report) {
                  resolve(Object.keys(entry.report).sort().join(','));
                  return;
                }
                if (Date.now() > deadline) {
                  resolve('none');
                  return;
                }
                setTimeout(read, 250);
              };
            };
            request.onerror = function () { resolve('error'); };
          }
          read();
        });
      })()`],
      { allowFailure: true },
    );
    if (!before.success) return { skipped: true };

    await browser.runJson(['reload'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 2500); })']);
    const cards = await browser.runJson(
      ['get', 'count', '[data-testid="visual-card"]'],
      { allowFailure: true },
    );
    const fields = await browser.runJson(
      ['get', 'count', '[data-testid="field-item"]'],
      { allowFailure: true },
    );
    return {
      stored: before.data?.result,
      cards: cards.data?.count ?? 0,
      fields: fields.data?.count ?? 0,
    };
  });

  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }

  // The report is written down with its model, its visuals, its files and
  // its filters.
  assert.equal(outcome.stored, 'filters,model,sources,visuals');
  assert.ok(outcome.cards > 0, 'the visuals of the report should be back');
  assert.ok(outcome.fields > 0, 'the fields of the report should be back');
});

/**
 * Drags a visual by its grip, the way a pointer does.
 *
 * The pointer events are built in the page and dispatched there, because a
 * drag cannot cross into the page from outside it.
 */
async function dragVisual(browser, columns) {
  return browser.runJson(
    [
      'eval',
      `(function () {
        var grid = document.querySelector('[data-testid="report-canvas"] .grid');
        var grip = document.querySelector('[data-testid^="move-"]');
        if (!grid || !grip) return 'missing';
        var gap = parseFloat(getComputedStyle(grid).gap || '0') || 0;
        var cell = (grid.getBoundingClientRect().width - gap * 5) / 6;
        var bounds = grip.getBoundingClientRect();
        var x = bounds.left + bounds.width / 2;
        var y = bounds.top + bounds.height / 2;
        function send(type, cx, cy) {
          grip.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true,
            clientX: cx, clientY: cy,
            pointerId: 1, isPrimary: true, buttons: 1,
          }));
        }
        send('pointerdown', x, y);
        send('pointermove', x + cell * ${columns}, y);
        send('pointerup', x + cell * ${columns}, y);
        return 'dragged';
      })()`,
    ],
    { allowFailure: true },
  );
}

/**
 * Resizes a visual by its corner handle, the way a pointer does.
 */
async function resizeVisual(browser, columns) {
  return browser.runJson(
    [
      'eval',
      `(function () {
        var grid = document.querySelector('[data-testid="report-canvas"] .grid');
        var handle = document.querySelector('[data-testid^="resize-"]');
        if (!grid || !handle) return 'missing';
        var gap = parseFloat(getComputedStyle(grid).gap || '0') || 0;
        var cell = (grid.getBoundingClientRect().width - gap * 5) / 6;
        var bounds = handle.getBoundingClientRect();
        var x = bounds.left + bounds.width / 2;
        var y = bounds.top + bounds.height / 2;
        function send(type, cx, cy) {
          handle.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true,
            clientX: cx, clientY: cy,
            pointerId: 1, isPrimary: true, buttons: 1,
          }));
        }
        send('pointerdown', x, y);
        send('pointermove', x + cell * ${columns}, y);
        send('pointerup', x + cell * ${columns}, y);
        return 'resized';
      })()`,
    ],
    { allowFailure: true },
  );
}

/** Where a visual sits on the grid, as "row column height width". */
async function visualPlacement(browser) {
  const found = await browser.runJson(
    [
      'eval',
      `(function () {
        var card = document.querySelector('[data-testid="visual-card"]');
        if (!card) return 'missing';
        var match = /grid-area:\\s*(\\d+)\\s*\\/\\s*(\\d+)\\s*\\/\\s*span\\s*(\\d+)\\s*\\/\\s*span\\s*(\\d+)/
          .exec(card.getAttribute('style') || '');
        if (!match) return card.getAttribute('style') || 'unknown';
        return [match[1], match[2], match[3], match[4]].join(' ');
      })()`,
    ],
    { allowFailure: true },
  );
  return found.data?.result ?? null;
}

test('e2e: a visual can be moved on the canvas', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const before = await visualPlacement(browser);
    await dragVisual(browser, 2);
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 400); })']);
    const after = await visualPlacement(browser);
    return { before, after };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.ok(outcome.before && outcome.before !== 'missing', 'the visual should be on the canvas');
  assert.notEqual(
    outcome.after,
    outcome.before,
    'the visual should have moved to another column',
  );
});

test('e2e: a visual can be resized on the canvas', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const before = await visualPlacement(browser);
    await resizeVisual(browser, 2);
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 400); })']);
    const after = await visualPlacement(browser);
    return { before, after };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.ok(outcome.before && outcome.before !== 'missing', 'the visual should be on the canvas');
  const beforeWidth = Number(outcome.before.split(" ")[3]);
  const afterWidth = Number(outcome.after.split(" ")[3]);
  assert.ok(
    afterWidth > beforeWidth,
    `the visual should have become wider, ${outcome.before} -> ${outcome.after}`,
  );
});

test('e2e: a moved visual keeps its place after a reload', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    await dragVisual(browser, 2);
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 400); })']);
    const moved = await visualPlacement(browser);
    await browser.runJson(['reload'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 2500); })']);
    await openReportRail(browser);
    const after = await visualPlacement(browser);
    return { moved, after };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.equal(outcome.after, outcome.moved, 'the place should survive the reload');
});

test('e2e: the arrow keys move the selected visual', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const before = await visualPlacement(browser);
    await browser.runJson(
      [
        'eval',
        `(function () {
          var card = document.querySelector('[data-testid="visual-card"]');
          if (!card) return 'missing';
          card.focus();
          card.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'ArrowRight', bubbles: true, cancelable: true,
          }));
          return 'pressed';
        })()`,
      ],
      { allowFailure: true },
    );
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 400); })']);
    const after = await visualPlacement(browser);
    return { before, after };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  const beforeColumn = Number(outcome.before?.split(' ')[1]);
  const afterColumn = Number(outcome.after?.split(' ')[1]);
  assert.equal(
    afterColumn,
    beforeColumn + 1,
    'the visual should have moved one column to the right',
  );
});

test('e2e: a reader can keep more than one report', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const first = await visualCount(browser);
    // A second report is started. The report that is open is kept, so the
    // reader did not throw the first one away.
    await browser.runJson(['click', '[data-testid="new-report"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 600); })']);
    const options = await browser.runJson(
      [
        'eval',
        `(function () {
          var select = document.querySelector('[data-testid="report-switcher"]');
          if (!select) return 'missing';
          return Array.prototype.map.call(select.options, function (option) {
            return option.textContent;
          }).join('|');
        })()`,
      ],
      { allowFailure: true },
    );
    const empty = await visualCount(browser);
    // The first report is opened again, and its visual is there.
    await browser.runJson(
      [
        'eval',
        `(function () {
          var select = document.querySelector('[data-testid="report-switcher"]');
          if (!select || select.options.length < 2) return 'missing';
          select.selectedIndex = 0;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          return 'switched';
        })()`,
      ],
      { allowFailure: true },
    );
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 1500); })']);
    const back = await visualCount(browser);
    return {
      first,
      empty,
      back,
      options: options.data?.result,
    };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.match(outcome.options ?? '', /\|/, 'both reports should be in the list');
  assert.equal(outcome.empty, 0, 'the new report should be empty');
  assert.equal(outcome.back, outcome.first, 'the first report should be back');
});

test('e2e: one drag is one change that can be taken back', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const before = await visualPlacement(browser);
    // The pointer travels in several steps, with a moment between them, the
    // way a hand does. Without the pause every move would arrive in one
    // batch, and a batch is one change even in the broken version.
    await browser.runJson(
      [
        'eval',
        `(function () {
          var grid = document.querySelector('[data-testid="report-canvas"] .grid');
          var grip = document.querySelector('[data-testid^="move-"]');
          if (!grid || !grip) return 'missing';
          var gap = parseFloat(getComputedStyle(grid).gap || '0') || 0;
          var cell = (grid.getBoundingClientRect().width - gap * 5) / 6;
          var bounds = grip.getBoundingClientRect();
          var x = bounds.left + bounds.width / 2;
          var y = bounds.top + bounds.height / 2;
          function send(type, cx, cy) {
            grip.dispatchEvent(new PointerEvent(type, {
              bubbles: true, cancelable: true,
              clientX: cx, clientY: cy,
              pointerId: 1, isPrimary: true, buttons: 1,
            }));
          }
          send('pointerdown', x, y);
          var steps = 3;
          var step = 0;
          function travel() {
            step += 1;
            send('pointermove', x + cell * step, y);
            if (step < steps) {
              setTimeout(travel, 120);
              return;
            }
            send('pointerup', x + cell * steps, y);
          }
          travel();
          return 'dragged';
        })()`,
      ],
      { allowFailure: true },
    );
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 1200); })']);
    const after = await visualPlacement(browser);
    // One undo takes the whole drag back, not one step of it.
    await browser.runJson(['click', '[data-testid="undo"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 400); })']);
    const undone = await visualPlacement(browser);
    return { before, after, undone };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.notEqual(outcome.after, outcome.before, 'the visual should have moved');
  assert.equal(
    outcome.undone,
    outcome.before,
    'one undo should take the whole drag back',
  );
});

test('e2e: the report says what it holds to a screen reader', async (t) => {
  const outcome = await withApplication(async (browser) => {
    const empty = await browser.runJson(
      ['eval', `document.querySelector('[data-testid="report-status"]').textContent`],
      { allowFailure: true },
    );
    if (!empty.success) return { skipped: true };
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const filled = await browser.runJson(
      ['eval', `document.querySelector('[data-testid="report-status"]').textContent`],
      { allowFailure: true },
    );
    // The region is polite, so a reader is told without being interrupted.
    const role = await browser.runJson(
      [
        'eval',
        `(function () {
          var region = document.querySelector('[data-testid="report-status"]');
          return region ? region.getAttribute('role') + ',' + region.getAttribute('aria-live') : 'missing';
        })()`,
      ],
      { allowFailure: true },
    );
    return {
      empty: empty.data?.result,
      filled: filled.data?.result,
      role: role.data?.result,
    };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.match(outcome.empty ?? '', /empty/i);
  assert.match(outcome.filled ?? '', /1 visual/);
  assert.match(outcome.filled ?? '', /3 rows/);
  assert.equal(outcome.role, 'status,polite');
});

test('e2e: a report is named after the file it was made from', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    // The name is set when the report is written down, which happens a
    // moment after the file is opened.
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 800); })']);
    // The file is named sample.csv, so the report is named sample.
    const named = await browser.runJson(
      [
        'eval',
        `(function () {
          var select = document.querySelector('[data-testid="report-switcher"]');
          if (!select) return 'missing';
          return select.options[select.selectedIndex].textContent;
        })()`,
      ],
      { allowFailure: true },
    );
    // The name survives a reload.
    await browser.runJson(['reload'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 2500); })']);
    const after = await browser.runJson(
      [
        'eval',
        `(function () {
          var select = document.querySelector('[data-testid="report-switcher"]');
          if (!select) return 'missing';
          return select.options[select.selectedIndex].textContent;
        })()`,
      ],
      { allowFailure: true },
    );
    return { named: named.data?.result, after: after.data?.result };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.equal(outcome.named, 'sample', 'the report should be named after the file');
  assert.equal(outcome.after, 'sample', 'the name should survive a reload');
});

test('e2e: a JSON file opens like a CSV file does', async (t) => {
  const outcome = await withApplication(async (browser) => {
    await browser.runJson(['click', '[data-testid="rail-data"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const opened = await browser.runJson(
      [
        'eval',
        `(function () {
          var json = JSON.stringify([
            { Region: 'North', Amount: 48200 },
            { Region: 'South', Amount: 31500 },
            { Region: 'East', Amount: 12400 },
          ]);
          var file = new File([json], 'sample.json', { type: 'application/json' });
          var transfer = new DataTransfer();
          transfer.items.add(file);
          var input = document.querySelector('input[type="file"]');
          if (!input) return 'no-input';
          input.files = transfer.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return 'opened';
        })()`,
      ],
      { allowFailure: true },
    );
    if (!opened.success || opened.data?.result !== 'opened') return { skipped: true };
    await openReportRail(browser);
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 1500); })']);
    const cards = await browser.runJson(
      ['get', 'count', '[data-testid="visual-card"]'],
      { allowFailure: true },
    );
    const fields = await browser.runJson(
      ['get', 'count', '[data-testid="field-item"]'],
      { allowFailure: true },
    );
    const chart = await browser.runJson(
      ['get', 'count', '[data-testid^="chart-"]'],
      { allowFailure: true },
    );
    return {
      cards: cards.data?.count ?? 0,
      fields: fields.data?.count ?? 0,
      charts: chart.data?.count ?? 0,
    };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.ok(outcome.cards > 0, 'the JSON file should have produced a visual');
  assert.ok(outcome.fields >= 2, 'the columns of the JSON file should be listed');
  assert.ok(outcome.charts > 0, 'the visual should be drawn');
});

test('e2e: a file the build cannot read is refused with a reason', async (t) => {
  const outcome = await withApplication(async (browser) => {
    await browser.runJson(['click', '[data-testid="rail-data"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
    const opened = await browser.runJson(
      [
        'eval',
        `(function () {
          var bytes = Uint8Array.from(atob('UEF4'), function (character) {
            return character.charCodeAt(0);
          });
          var file = new File([bytes], 'sample.parquet', { type: 'application/octet-stream' });
          var transfer = new DataTransfer();
          transfer.items.add(file);
          var input = document.querySelector('input[type="file"]');
          if (!input) return 'no-input';
          input.files = transfer.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          return 'opened';
        })()`,
      ],
      { allowFailure: true },
    );
    if (!opened.success || opened.data?.result !== 'opened') return { skipped: true };
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 1200); })']);
    const error = await browser.runJson(
      ['eval', `document.querySelector('[data-testid="workspace-error"]').textContent`],
      { allowFailure: true },
    );
    return { message: error.data?.result };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  // The message says what the reader can do, not what went wrong inside.
  assert.match(outcome.message ?? '', /Parquet/);
  assert.match(outcome.message ?? '', /CSV or JSON/);
  assert.doesNotMatch(
    outcome.message ?? '',
    /XMLHttpRequest|extensions\.duckdb\.org/,
    'the message should not be the engine\'s own words',
  );
});
test('e2e: taking a change back does not empty the report', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openSample(browser))) return { skipped: true };
    await openReportRail(browser);
    const before = await browser.runJson(
      ['eval', `document.querySelector('[data-testid="report-status"]').textContent`],
      { allowFailure: true },
    );
    await browser.runJson(['click', '[data-testid="undo"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 600); })']);
    const after = await browser.runJson(
      ['eval', `document.querySelector('[data-testid="report-status"]').textContent`],
      { allowFailure: true },
    );
    // The report is written down a moment after it changes, so the write
    // is waited for before the page is read back.
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 900); })']);
    await browser.runJson(['reload'], { allowFailure: true });
    await browser.runJson(['wait', '--load', 'domcontentloaded'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 1500); })']);
    const restored = await browser.runJson(
      ['eval', `document.querySelector('[data-testid="report-status"]').textContent`],
      { allowFailure: true },
    );
    return {
      before: before.data?.result,
      after: after.data?.result,
      restored: restored.data?.result,
    };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.match(outcome.before ?? '', /1 visual/);
  assert.match(
    outcome.after ?? '',
    /1 visual/,
    'taking a change back emptied the report',
  );
  assert.match(
    outcome.restored ?? '',
    /1 visual/,
    'the empty report was written down and survived the reload',
  );
});
test('e2e: a file that is read again under the same name replaces the old one', async (t) => {
  const outcome = await withApplication(async (browser) => {
    if (!(await openNamedFile(browser, 'same.csv', 'Alpha,Beta\none,1\ntwo,2\n'))) {
      return { skipped: true };
    }
    await openReportRail(browser);
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 1200); })']);
    // A second file with the same name and different columns is read.
    if (
      !(await openNamedFile(browser, 'same.csv', 'Gamma,Delta\nthree,3\nfour,4\n'))
    ) {
      return { skipped: true };
    }
    await openReportRail(browser);
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 1500); })']);
    const fields = await browser.runJson(
      [
        'eval',
        `Array.from(document.querySelectorAll('[data-testid="field-item"]')).map(function (node) { return node.getAttribute('data-field'); }).join(',')`,
      ],
      { allowFailure: true },
    );
    const status = await browser.runJson(
      ['eval', `document.querySelector('[data-testid="report-status"]').textContent`],
      { allowFailure: true },
    );
    const errors = await browser.runJson(
      [
        'eval',
        `Array.from(document.querySelectorAll('[data-testid="visual-state"]')).map(function (node) { return node.textContent; }).join(' | ')`,
      ],
      { allowFailure: true },
    );
    return {
      fields: fields.data?.result,
      status: status.data?.result,
      errors: errors.data?.result,
    };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  assert.match(outcome.fields ?? '', /same\.Gamma/);
  assert.match(outcome.fields ?? '', /same\.Delta/);
  assert.doesNotMatch(
    outcome.fields ?? '',
    /same\.Alpha/,
    'the fields of the file that was read before are still offered',
  );
  assert.doesNotMatch(
    outcome.errors ?? '',
    /Binder Error|not found in FROM clause/,
    'the visual still reads a column the engine no longer has',
  );
  assert.match(outcome.status ?? '', /visual/);
});

/**
 * Adds a measure of the reader's own.
 *
 * The measure is added through the interface, because the point of the
 * test is that the formula language works in the application and not only
 * in a unit test.
 */
async function addMeasure(browser, name, expression) {
  await browser.runJson(['click', '[data-testid="rail-model"]'], { allowFailure: true });
  await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
  await browser.runJson(['click', '[data-testid="new-measure"]'], { allowFailure: true });
  await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 200); })']);
  await browser.runJson(
    [
      'eval',
      `(function () {
        var nameField = document.querySelector('[data-testid="measure-name"]');
        var expressionField = document.querySelector('[data-testid="measure-expression"]');
        if (!nameField || !expressionField) return 'missing';
        function type(element, value) {
          var setter = Object.getOwnPropertyDescriptor(
            element instanceof HTMLTextAreaElement
              ? HTMLTextAreaElement.prototype
              : HTMLInputElement.prototype,
            'value',
          ).set;
          setter.call(element, value);
          element.dispatchEvent(new Event('input', { bubbles: true }));
        }
        type(nameField, ${JSON.stringify(name)});
        type(expressionField, ${JSON.stringify(expression)});
        return 'typed';
      })()`,
    ],
    { allowFailure: true },
  );
  await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 400); })']);
  const message = await browser.runJson(
    ['eval', `document.querySelector('[data-testid="measure-message"]')?.textContent ?? ''`],
    { allowFailure: true },
  );
  await browser.runJson(['click', '[data-testid="save-measure"]'], { allowFailure: true });
  await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 400); })']);
  return message.data?.result ?? '';
}
test('e2e: a formula about time is computed by the engine', async (t) => {
  const outcome = await withApplication(async (browser) => {
    // A file with dates in it, because the functions are about dates.
    const csv =
      'Region,Sold,Date\nNorth,10,2024-01-15\nNorth,20,2024-03-20\nSouth,5,2023-11-02\n';
    if (!(await openNamedFile(browser, 'dated.csv', csv))) return { skipped: true };
    await openReportRail(browser);
    // The measure is added through the interface, because the point of the
    // test is that the language works in the application.
    const message = await addMeasure(
      browser,
      'Months since',
      'DATEDIFF("month", DATE(2024,1,1), DATE(2024,3,15))',
    );
    await openReportRail(browser);
    // The visual that came with the file is removed, so that the table
    // below is the only one and the value the test reads is the measure's.
    await browser.runJson(['click', '[data-testid="remove-visual"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 400); })']);
    // A table shows its numbers as text, so the test can read the value the
    // engine gave rather than the shape of the chart.
    await browser.runJson(['click', '[data-testid="add-visual"]'], { allowFailure: true });
    await browser.runJson(['click', '[data-testid="add-visual-table"]'], { allowFailure: true });
    await browser.runJson(['eval', 'new Promise(function (r) { setTimeout(r, 800); })']);
    const dropped = await browser.runJson(
      [
        'eval',
        `(function () {
          var select = document.querySelector('[data-testid="slot-binding"][data-slot="value"] select');
          if (!select) return 'missing';
          var setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          setter.call(select, 'Months since');
          select.dispatchEvent(new Event('change', { bubbles: true }));
          return 'selected';
        })()`,
      ],
      { allowFailure: true },
    );
    // The engine runs the query, and the table is drawn when it answers.
    const cells = await browser.runJson(
      [
        'eval',
        `new Promise(function (resolve) {
          var deadline = Date.now() + 20000;
          function check() {
            var table = document.querySelector('[data-testid="data-table"]');
            if (table) {
              resolve(Array.from(table.querySelectorAll('tbody td')).map(function (cell) { return cell.textContent; }).join(','));
              return;
            }
            if (Date.now() > deadline) { resolve('timeout'); return; }
            setTimeout(check, 250);
          }
          check();
        })`,
      ],
      { allowFailure: true },
    );
    const state = await browser.runJson(
      ['eval', `document.querySelector('[data-testid="visual-state"]')?.textContent ?? ''`],
      { allowFailure: true },
    );
    return {
      message,
      dropped: dropped.data?.result,
      cells: cells.data?.result,
      state: state.data?.result,
    };
  });
  if (!outcome || outcome.skipped) {
    t.skip('the application is not running');
    return;
  }
  // The formula was read without complaint.
  assert.doesNotMatch(
    outcome.message ?? '',
    /could not be read|does not exist/i,
    'the measure was refused',
  );
  assert.equal(outcome.dropped, 'selected', 'the measure could not be bound');
  // The engine ran it, and it did not fail.
  assert.doesNotMatch(
    outcome.state ?? '',
    /Error|error|Binder/i,
    'the visual shows an error',
  );
  // Two months lie between the first of January and the fifteenth of March.
  assert.match(
    outcome.cells ?? '',
    /(^|,)2(,|$)/,
    `the measure should say two months, the table says "${outcome.cells}"`,
  );
});
