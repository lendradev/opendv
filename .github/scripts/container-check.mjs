#!/usr/bin/env node
// Container check.
//
// The container serves the export through nginx, and nginx has its own
// rules about file types that the development server does not. Two files
// matter:
//
//   - the engine bundle, which is a JavaScript module. A browser refuses
//     to import a module that is served with the wrong type, and the
//     application then cannot read any file at all. The failure is
//     silent in the build and fatal in the use.
//   - the web manifest, which the browser reads to install the
//     application. A manifest served with the wrong type, together with
//     the nosniff header the container sends, leaves the application
//     uninstallable.
//
// Both are checked here, against the image that would be published.
//
// Run: node .github/scripts/container-check.mjs
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const IMAGE = "opendv:ci-check";
const CONTAINER = "opendv-ci-check";
const PORT = 8099;

/** The files that have to be served with a given type. */
const EXPECTED = [
  { path: "/", type: "text/html" },
  { path: "/vendor/engine.mjs", type: "application/javascript" },
  { path: "/manifest.webmanifest", type: "application/manifest+json" },
  { path: "/sw.js", type: "application/javascript" },
];

/** The security headers the container has to send. */
const HEADERS = [
  "content-security-policy",
  "x-content-type-options",
  "referrer-policy",
];

function run(command, args) {
  return spawnSync(command, args, { encoding: "utf8" });
}

async function main() {
  const removed = run("docker", ["rm", "-f", CONTAINER]);
  if (removed.status !== 0) {
    process.stderr.write(removed.stderr ?? "");
  }
  const started = run("docker", [
    "run",
    "--detach",
    "--name",
    CONTAINER,
    "--publish",
    `127.0.0.1:${PORT}:8080`,
    IMAGE,
  ]);
  if (started.status !== 0) {
    process.stderr.write("The container did not start.\n");
    process.stderr.write(started.stderr ?? "");
    process.exit(1);
  }

  let failures = 0;
  try {
    // The container needs a moment to serve its first request.
    await waitForServer();
    for (const entry of EXPECTED) {
      const response = await fetch(`http://127.0.0.1:${PORT}${entry.path}`);
      const type = response.headers.get("content-type") ?? "";
      if (!type.startsWith(entry.type)) {
        failures += 1;
        process.stderr.write(
          `${entry.path} is served as "${type}", and it has to be "${entry.type}".\n`,
        );
      }
    }
    const page = await fetch(`http://127.0.0.1:${PORT}/`);
    for (const header of HEADERS) {
      if (!page.headers.has(header)) {
        failures += 1;
        process.stderr.write(`The container does not send the ${header} header.\n`);
      }
    }
    await checkPolicy(page);
  } finally {
    run("docker", ["rm", "-f", CONTAINER]);
  }

  if (failures > 0) {
    process.stderr.write(`Container check failed: ${failures} problem(s).\n`);
    process.exit(1);
  }
  process.stdout.write(
    `Container check passed: ${EXPECTED.length} file types and ${HEADERS.length} headers.\n`,
  );
}

/**
 * Checks that the policy is the one the project wrote down.
 *
 * The policy is stated in three places: in the page, in the development
 * server and in the container. They have to be the same policy, because a
 * policy that has drifted is a policy nobody can rely on - and a page that
 * carries no policy at all is what a self-hoster gets when their server
 * knows nothing about headers.
 */
async function checkPolicy(page) {
  const policy = readFileSync(
    join(PROJECT_ROOT, "src", "lib", "security", "policy.txt"),
    "utf8",
  ).trim();
  const header = page.headers.get("content-security-policy") ?? "";
  if (header.trim() !== policy) {
    failures += 1;
    process.stderr.write(
      `The container sends a content security policy that is not the one the project wrote down.\n  sent: ${header.trim()}\n  written: ${policy}\n`,
    );
  }
  // The page carries the policy too, so that a deployment that serves the
  // export from a server without headers still has one.
  const html = await page.text();
  if (!html.includes('http-equiv="Content-Security-Policy"')) {
    failures += 1;
    process.stderr.write(
      "The page carries no content security policy of its own.\n",
    );
  }
}

/** Waits for the container to answer, for as long as it takes to start. */
async function waitForServer() {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/`);
      if (response.ok) return;
    } catch {
      // The container is not answering yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The container did not start answering.");
}

await main();
