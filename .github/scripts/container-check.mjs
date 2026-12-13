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
