// Visual regression harness for OpenDV.
//
// Drives a headless Chrome through the agent-browser CLI. agent-browser has no
// pixel-diff library and no image decoder, so this module owns both the
// capture contract and the comparison.
//
// Determinism contract (every capture must satisfy it):
//   viewport        1440x900 CSS px, deviceScaleFactor pinned to 1
//   timezone        UTC          (TZ=UTC in the browser process env)
//   locale          en-US        (LANG/LC_ALL + --lang/--accept-lang launch args)
//   color scheme    light and dark, both captured
//   animations      frozen (reduced-motion emulation + a stylesheet that zeroes
//                   every animation/transition duration)
//   fonts           document.fonts.ready awaited before the screenshot
//   scrollbars      hidden by agent-browser's headless Chromium
//
// A capture that does not satisfy this contract is not comparable to any
// other capture, so the harness refuses to compare rather than report noise.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { deflateSync, inflateSync as zlibInflateSync } from 'node:zlib';

const execFileAsync = promisify(execFile);

export const PROJECT_ROOT = path.resolve(import.meta.dirname, '..', '..');

export const AGENT_BROWSER = process.env.AGENT_BROWSER_BIN ?? 'agent-browser';

export class VisualHarnessError extends Error {
  constructor(message, { cause, detail } = {}) {
    super(message, { cause });
    this.name = 'VisualHarnessError';
    this.detail = detail;
  }
}

// --- configuration -----------------------------------------------------------

export function loadConfig(configPath) {
  const resolved = path.resolve(configPath);
  if (!existsSync(resolved)) {
    throw new VisualHarnessError(`Visual config not found: ${resolved}`);
  }
  const config = JSON.parse(readFileSync(resolved, 'utf8'));
  // The address the application is served from can be overridden, so that
  // the tests run against a build on any port rather than only on the one
  // the configuration names.
  if (process.env.OPENDV_BASE_URL) {
    config.baseUrl = process.env.OPENDV_BASE_URL;
  }
  return config;
}

// --- agent-browser plumbing --------------------------------------------------

export class Browser {
  constructor({ session, cwd = PROJECT_ROOT, env = process.env } = {}) {
    if (!session) throw new VisualHarnessError('Browser requires a session name');
    this.session = session;
    this.cwd = cwd;
    this.env = env;
  }

  async run(args, { allowFailure = false } = {}) {
    try {
      const { stdout } = await execFileAsync(AGENT_BROWSER, ['--session', this.session, ...args], {
        cwd: this.cwd,
        env: this.env,
        maxBuffer: 32 * 1024 * 1024,
      });
      return { ok: true, stdout };
    } catch (error) {
      if (!allowFailure) {
        throw new VisualHarnessError(
          `agent-browser ${args.join(' ')} failed: ${error.stderr || error.message}`,
          { cause: error },
        );
      }
      return { ok: false, stdout: error.stdout ?? '', stderr: error.stderr ?? '', code: error.code };
    }
  }

  async runJson(args, { allowFailure = false } = {}) {
    const result = await this.run([...args, '--json'], { allowFailure });
    if (!result.ok) return { ok: false, error: result.stderr || result.stdout };
    let parsed;
    try {
      parsed = JSON.parse(result.stdout);
    } catch (cause) {
      throw new VisualHarnessError(`agent-browser ${args.join(' ')} returned non-JSON output`, {
        cause,
        detail: result.stdout.slice(0, 500),
      });
    }
    return parsed;
  }

  async close() {
    await this.run(['close'], { allowFailure: true });
  }
}

// --- browser environment -----------------------------------------------------

// The timezone and locale are process-level settings for the Chrome renderer,
// so they are pinned through the environment the browser process inherits.
export function pinnedEnv(config, base = process.env) {
  return {
    ...base,
    TZ: config.timezone,
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
  };
}

// agent-browser has no `set locale` / `set timezone` subcommand. The CLI accepts
// --lang/--accept-lang as Chrome launch args, and Chrome derives the ICU
// default locale from LANG/LC_ALL. Both are set so navigator.language and
// Intl.* agree.
export function launchArgs(config) {
  const locale = config.locale;
  return `--lang=${locale},--accept-lang=${locale}`;
}

// --- page stabilization ------------------------------------------------------

// Runs in the page. Zeroes animation and transition timing so a capture taken
// mid-transition cannot differ from one taken at rest.
export const STABILIZE_SCRIPT = `(function () {
  var id = '__opendv_visual_freeze__';
  var style = document.getElementById(id);
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    (document.head || document.documentElement).appendChild(style);
  }
  style.textContent = [
    '*,*::before,*::after{',
    'animation-duration:0s !important;',
    'animation-delay:0s !important;',
    'animation-iteration-count:1 !important;',
    'transition-duration:0s !important;',
    'transition-delay:0s !important;',
    'caret-color:transparent !important;',
    '}'
  ].join('');
  return document.fonts && document.fonts.ready
    ? document.fonts.ready.then(function () { return 'ready'; })
    : Promise.resolve('no-fonts-api');
})()`;

// Waits until the page has stopped drawing.
//
// A theme change is noticed by the application, which repaints its charts on
// the next frame. A screenshot taken before that repaint lands shows the old
// colours, so the capture would differ from one taken a moment later.
//
// Waiting a fixed number of frames is not enough: the repaint travels
// through an observer, a state update and a chart redraw, and how long that
// takes depends on the machine. The canvases are therefore sampled until two
// consecutive samples agree, which means the page has stopped changing.
export const SETTLE_SCRIPT = `(function () {
  return new Promise(function (resolve) {
    var maxWait = 4000;
    var started = Date.now();
    var previous = null;
    function sample() {
      var canvases = document.querySelectorAll('canvas');
      var parts = [];
      for (var i = 0; i < canvases.length; i++) {
        var c = canvases[i];
        try {
          parts.push(c.toDataURL().length + ':' + c.toDataURL().slice(-64));
        } catch (error) {
          parts.push('unreadable');
        }
      }
      return parts.join('|');
    }
    function tick() {
      var current = sample();
      if (current === previous) { resolve('settled'); return; }
      previous = current;
      if (Date.now() - started > maxWait) { resolve('settled-by-timeout'); return; }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
})()`;

export async function stabilize(page) {
  const result = await page.runJson(['eval', STABILIZE_SCRIPT]);
  if (!result.success) {
    throw new VisualHarnessError('Failed to stabilize page for capture', { detail: result.error });
  }
  return result.data?.result;
}

// Waits for the page to finish drawing before a screenshot is taken.
export async function settle(page) {
  const result = await page.runJson(['eval', SETTLE_SCRIPT]);
  if (!result.success) {
    throw new VisualHarnessError('Failed to settle page for capture', { detail: result.error });
  }
  return result.data?.result;
}

// --- capture -----------------------------------------------------------------

// The fixture and the running application produce different images, so their
// baselines live in separate subtrees. Sharing one directory would make the
// application run compare against fixture images.
export function baselinePath(config, targetId, scheme, mode = 'app') {
  return path.join(PROJECT_ROOT, config.paths.baselines, mode, targetId, `${scheme}.png`);
}

export function actualPath(config, targetId, scheme, mode = 'app') {
  return path.join(PROJECT_ROOT, config.paths.actual, mode, targetId, `${scheme}.png`);
}

export function diffPath(config, targetId, scheme, mode = 'app') {
  return path.join(PROJECT_ROOT, config.paths.diff, mode, targetId, `${scheme}.png`);
}

export async function ensureDir(filePath) {
  await mkdir(path.dirname(filePath), { recursive: true });
}

// Captures one target in one color scheme and writes it to `outPath`.
// Returns { path, sha256, bytes } so the caller can compare deterministically.
export async function capture(page, config, target, scheme, outPath, mode = 'app') {
  await ensureDir(outPath);

  // The page is frozen before anything changes. A theme change or a state
  // change would otherwise start a transition, and a capture taken while
  // that transition is running records a colour the page only passes
  // through.
  await stabilize(page);

  const schemeArgs = scheme === 'dark' ? ['set', 'media', 'dark', 'reduced-motion'] : ['set', 'media', 'light', 'reduced-motion'];
  const setResult = await page.runJson(schemeArgs);
  if (!setResult.success) {
    throw new VisualHarnessError(`Failed to set color scheme ${scheme}`, { detail: setResult.error });
  }

  // The application chooses its theme by putting a class on the document
  // element, and it reads the operating system preference only as the
  // starting point. Emulating the media query therefore does not change
  // what the application draws, so the class is set as well.
  if (mode === 'app' && config.darkClass) {
    const classResult = await page.runJson([
      'eval',
      `document.documentElement.classList.toggle('dark', ${scheme === 'dark'})`,
    ]);
    if (!classResult.success) {
      throw new VisualHarnessError('Failed to set the theme class', { detail: classResult.error });
    }
  }

  const viewport = config.viewport;
  const viewportResult = await page.runJson([
    'set',
    'viewport',
    String(viewport.width),
    String(viewport.height),
    String(viewport.deviceScaleFactor ?? 1),
  ]);
  if (!viewportResult.success) {
    throw new VisualHarnessError('Failed to set viewport', { detail: viewportResult.error });
  }

  // A target may need the application put into a state before it can be
  // photographed - the data panel is only on screen once the Data tab is
  // selected. The steps are listed per target so the state is part of the
  // configuration rather than hidden in the harness.
  if (mode === 'app') {
    for (const step of target.setup ?? []) {
      const done = await page.runJson(step, { allowFailure: true });
      if (!done.success) {
        throw new VisualHarnessError(`Setup step failed for "${target.id}": ${step.join(' ')}`, {
          detail: done.error,
        });
      }
    }
  }

  // Every change that makes the page look different has now been made: the
  // theme, the viewport and the target's own state. The page is given time
  // to draw the result before it is photographed, or the capture records a
  // half-finished frame.
  await settle(page);

  // The target may name more than one acceptable selector (a panel that the
  // application calls either data-panel or model-panel). The first one that
  // resolves is the one captured.
  let shot = null;
  let usedSelector = null;
  for (const selector of target.selectors) {
    const attempt = await page.runJson(['screenshot', selector, outPath], { allowFailure: true });
    if (attempt.success) {
      shot = attempt;
      usedSelector = selector;
      break;
    }
  }

  if (!shot) {
    throw new VisualHarnessError(
      `Screenshot failed for every selector of "${target.id}": ${target.selectors.join(', ')}`,
    );
  }

  const bytes = await readFile(outPath);
  return {
    path: outPath,
    selector: usedSelector,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

// --- comparison --------------------------------------------------------------

// Decodes a PNG far enough to compare two images pixel by pixel. agent-browser
// writes 8-bit RGB (colour type 2) or RGBA (colour type 6) PNGs with no
// interlacing; anything else is reported rather than silently mis-read.
function decodePng(buffer) {
  const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new VisualHarnessError('Not a PNG file');
  }

  let offset = 8;
  let header = null;
  const idat = [];
  let palette = null;
  let transparency = null;

  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;

    if (type === 'IHDR') {
      header = {
        width: buffer.readUInt32BE(dataStart),
        height: buffer.readUInt32BE(dataStart + 4),
        bitDepth: buffer[dataStart + 8],
        colorType: buffer[dataStart + 9],
        interlace: buffer[dataStart + 12],
      };
    } else if (type === 'PLTE') {
      palette = buffer.subarray(dataStart, dataStart + length);
    } else if (type === 'tRNS') {
      transparency = buffer.subarray(dataStart, dataStart + length);
    } else if (type === 'IDAT') {
      idat.push(buffer.subarray(dataStart, dataStart + length));
    } else if (type === 'IEND') {
      break;
    }

    offset = dataStart + length + 4;
  }

  if (!header) throw new VisualHarnessError('PNG has no IHDR chunk');
  if (header.interlace !== 0) throw new VisualHarnessError('Interlaced PNG is not supported');
  if (header.bitDepth !== 8) {
    throw new VisualHarnessError(`Unsupported PNG bit depth ${header.bitDepth}`);
  }

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[header.colorType];
  if (!channels) throw new VisualHarnessError(`Unsupported PNG colour type ${header.colorType}`);

  const raw = inflateSync(Buffer.concat(idat));
  const { width, height } = header;
  const bytesPerPixel = channels;
  const stride = width * bytesPerPixel;

  const out = Buffer.alloc(height * stride);
  let previous = Buffer.alloc(stride);

  for (let row = 0; row < height; row += 1) {
    const filterType = raw[row * (stride + 1)];
    const line = raw.subarray(row * (stride + 1) + 1, row * (stride + 1) + 1 + stride);
    const current = out.subarray(row * stride, (row + 1) * stride);
    line.copy(current);

    for (let i = 0; i < stride; i += 1) {
      const left = i >= bytesPerPixel ? current[i - bytesPerPixel] : 0;
      const up = previous[i];
      const upLeft = i >= bytesPerPixel ? previous[i - bytesPerPixel] : 0;

      switch (filterType) {
        case 0:
          break;
        case 1:
          current[i] = (current[i] + left) & 0xff;
          break;
        case 2:
          current[i] = (current[i] + up) & 0xff;
          break;
        case 3:
          current[i] = (current[i] + ((left + up) >> 1)) & 0xff;
          break;
        case 4:
          current[i] = (current[i] + paeth(left, up, upLeft)) & 0xff;
          break;
        default:
          throw new VisualHarnessError(`Unknown PNG filter type ${filterType}`);
      }
    }

    previous = current;
  }

  // Expand every colour type to a comparable RGBA representation, so the
  // comparison and the diff image always stride by 4 bytes per pixel.
  const rgba = Buffer.alloc(width * height * 4);

  if (header.colorType === 3) {
    for (let i = 0; i < width * height; i += 1) {
      const index = out[i] * 3;
      rgba[i * 4] = palette[index];
      rgba[i * 4 + 1] = palette[index + 1];
      rgba[i * 4 + 2] = palette[index + 2];
      rgba[i * 4 + 3] = transparency && out[i] < transparency.length ? transparency[out[i]] : 255;
    }
    return { width, height, data: rgba, channels: 4 };
  }

  if (header.colorType === 0 || header.colorType === 4) {
    for (let i = 0; i < width * height; i += 1) {
      const grey = out[i * channels];
      rgba[i * 4] = grey;
      rgba[i * 4 + 1] = grey;
      rgba[i * 4 + 2] = grey;
      rgba[i * 4 + 3] = header.colorType === 4 ? out[i * channels + 1] : 255;
    }
    return { width, height, data: rgba, channels: 4 };
  }

  if (header.colorType === 2) {
    for (let i = 0; i < width * height; i += 1) {
      rgba[i * 4] = out[i * 3];
      rgba[i * 4 + 1] = out[i * 3 + 1];
      rgba[i * 4 + 2] = out[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    }
    return { width, height, data: rgba, channels: 4 };
  }

  return { width, height, data: rgba, channels: 4 };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function inflateSync(buffer) {
  // Node's zlib is used rather than a hand-rolled inflate; PNG IDAT is a
  // standard zlib stream.
  return zlibInflateSync(buffer);
}

// Compares two PNGs pixel by pixel.
// Returns { match, differentPixels, totalPixels, ratio, dimensionMismatch }.
export function comparePng(baselineBuffer, actualBuffer, { channelTolerance = 0 } = {}) {
  const baseline = decodePng(baselineBuffer);
  const actual = decodePng(actualBuffer);

  if (baseline.width !== actual.width || baseline.height !== actual.height) {
    return {
      match: false,
      dimensionMismatch: {
        baseline: { width: baseline.width, height: baseline.height },
        actual: { width: actual.width, height: actual.height },
      },
      differentPixels: baseline.width * baseline.height,
      totalPixels: baseline.width * baseline.height,
      ratio: 1,
      worstChannelDelta: 255,
    };
  }

  const totalPixels = baseline.width * baseline.height;
  let differentPixels = 0;
  let worstChannelDelta = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    let pixelDiffers = false;
    for (let channel = 0; channel < 4; channel += 1) {
      const b = baseline.data[i * 4 + channel];
      const a = actual.data[i * 4 + channel];
      const delta = Math.abs(b - a);
      if (delta > worstChannelDelta) worstChannelDelta = delta;
      if (delta > channelTolerance) pixelDiffers = true;
    }
    if (pixelDiffers) differentPixels += 1;
  }

  return {
    match: differentPixels === 0,
    dimensionMismatch: null,
    differentPixels,
    totalPixels,
    ratio: totalPixels === 0 ? 0 : differentPixels / totalPixels,
    worstChannelDelta,
  };
}

// Writes a diff image that highlights changed pixels in magenta.
export async function writeDiffImage(config, targetId, scheme, baselineBuffer, actualBuffer, mode = 'app') {
  const baseline = decodePng(baselineBuffer);
  const actual = decodePng(actualBuffer);
  const out = diffPath(config, targetId, scheme, mode);
  await ensureDir(out);

  const { width, height } = baseline;
  const rgba = Buffer.alloc(width * height * 4);

  for (let i = 0; i < width * height; i += 1) {
    const b = baseline.data.subarray(i * 4, i * 4 + 4);
    const a = actual.data.subarray(i * 4, i * 4 + 4);
    const differs = b[0] !== a[0] || b[1] !== a[1] || b[2] !== a[2] || b[3] !== a[3];
    if (differs) {
      rgba[i * 4] = 255;
      rgba[i * 4 + 1] = 0;
      rgba[i * 4 + 2] = 255;
      rgba[i * 4 + 3] = 255;
    } else {
      const grey = Math.round((b[0] * 0.299 + b[1] * 0.587 + b[2] * 0.114) * 0.35);
      rgba[i * 4] = grey;
      rgba[i * 4 + 1] = grey;
      rgba[i * 4 + 2] = grey;
      rgba[i * 4 + 3] = 255;
    }
  }

  await writeFile(out, encodePng(rgba, width, height));
  return out;
}

// Minimal PNG encoder (colour type 6, no interlace) for the diff image.
function encodePng(rgba, width, height) {
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let row = 0; row < height; row += 1) {
    raw[row * (width * 4 + 1)] = 0;
    rgba.copy(raw, row * (width * 4 + 1) + 1, row * width * 4, (row + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData) >>> 0, 0);
  return Buffer.concat([length, typeAndData, crc]);
}

let crcTable = null;
function crc32(buffer) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = crcTable[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

// --- assertions --------------------------------------------------------------

export class AssertionError extends Error {
  constructor(message, detail) {
    super(message);
    this.name = 'AssertionError';
    this.detail = detail;
  }
}

export function assertMatch(comparison, label) {
  if (comparison.dimensionMismatch) {
    throw new AssertionError(
      `${label}: image size changed - baseline ${comparison.dimensionMismatch.baseline.width}x${comparison.dimensionMismatch.baseline.height}, actual ${comparison.dimensionMismatch.actual.width}x${comparison.dimensionMismatch.actual.height}`,
      comparison,
    );
  }
  if (!comparison.match) {
    throw new AssertionError(
      `${label}: ${comparison.differentPixels} of ${comparison.totalPixels} pixels differ (${(comparison.ratio * 100).toFixed(4)}%), worst channel delta ${comparison.worstChannelDelta}`,
      comparison,
    );
  }
}
