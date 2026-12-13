#!/usr/bin/env node
// Policy guard.
//
// The Content Security Policy is stated in three places: in the page, in
// the development server and in the container. The page carries one so that
// a self-hoster whose server knows nothing about headers still has one,
// and the servers send the whole of it.
//
// The check runs on the BUILT ARTEFACT, because the artefact is what a
// reader is given. A page that lost its policy on the way out is a page
// that runs with no policy at all, and nothing else in the build notices.
import { readFileSync } from "node:fs";
import path from "node:path";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const exportDir = path.resolve(process.argv[2] ?? "out");

const policy = readFileSync(
  join(PROJECT_ROOT, "src", "lib", "security", "policy.txt"),
  "utf8",
).trim();

/**
 * The policy as a page can carry it.
 *
 * A policy in a meta tag cannot carry every directive. frame-ancestors,
 * report-uri and sandbox are ignored there, so they are left out rather
 * than left in to be ignored.
 */
const metaPolicy = policy
  .split(";")
  .map((directive) => directive.trim())
  .filter((directive) => directive !== "" && !directive.startsWith("frame-ancestors"))
  .join("; ")
  .trim();

const html = readFileSync(path.join(exportDir, "index.html"), "utf8");

if (!html.includes('http-equiv="Content-Security-Policy"')) {
  console.error(
    "::error::the page carries no content security policy of its own.",
  );
  process.exit(1);
}

// The policy in the page is written with the quotes as entities, because
// that is how a page writes an attribute. The comparison has to be made
// against the same shape.
const encoded = metaPolicy.replace(/'/g, "&#x27;");
if (!html.includes(encoded)) {
  console.error(
    "::error::the policy in the page is not the one the project wrote down.",
  );
  console.error(`  written: ${metaPolicy}`);
  process.exit(1);
}

// The directives that a page cannot carry are left out of the page on
// purpose, and they have to be there in the policy the project wrote
// down, because that is the one the servers send.
if (!policy.includes("frame-ancestors 'none'")) {
  console.error(
    "::error::the policy does not forbid the page from being framed.",
  );
  process.exit(1);
}

console.log(
  `Policy guard passed: the page carries the policy, and the policy forbids framing.`,
);
