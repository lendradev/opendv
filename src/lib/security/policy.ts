// The Content Security Policy.
//
// The application reads files the reader opens and runs queries against
// them, and it makes no connection to any host but its own. The policy is
// what says that, and it is the only control standing between a reader
// and a file they do not trust.
//
// The policy is written down once, in policy.txt, because it is stated in
// three places: in the page, in the development server that serves the
// export, and in the container that serves it. Three copies of a policy
// that is written out longhand drift apart without anybody noticing, and a
// policy that has drifted is a policy nobody can rely on.

import { readFileSync } from "node:fs";
import path from "node:path";

// The build runs from the root of the project, and the policy sits inside
// it. A build that runs from somewhere else cannot find the policy, and a
// page that carries no policy is a page that runs with none, so the file
// has to be there.
const FILE = path.join(process.cwd(), "src", "lib", "security", "policy.txt");

/**
 * The policy as a server sends it.
 *
 * This is the whole policy, including the directives a page cannot carry.
 */
export const POLICY = readFileSync(FILE, "utf8").trim();

/**
 * The policy as a page carries it.
 *
 * A policy in a meta tag cannot carry every directive. frame-ancestors,
 * report-uri and sandbox are ignored there, because a page cannot say
 * anything about how it is framed or about what may report about it. The
 * directives that a page cannot carry are left out rather than left in to
 * be ignored, so that what the page says is what the page means.
 *
 * A server that sends the policy as a header sends the whole of it, and
 * the two together are the same policy.
 */
export const META_POLICY = POLICY.split(";")
  .map((directive) => directive.trim())
  .filter((directive) => directive !== "" && !directive.startsWith("frame-ancestors"))
  .join("; ")
  .trim();
