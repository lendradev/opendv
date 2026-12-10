# Privacy Policy

**Last updated: 2026-12-10**

Open Data Visualizer ("OpenDV") is built so that your data never has to leave
your device. This policy describes what the software does with your data, and
what it does not do.

## The short version

- Your data is processed **in your browser**, on your own machine.
- We do **not** receive, collect, transmit, or store your data. We have no
  server that holds it.
- We do **not** run analytics, telemetry, tracking, or advertising.
- We do **not** require an account.

## What stays on your device

OpenDV runs the analysis engine inside your browser as WebAssembly. When you
open a file, connect to a database, or build a report, the work happens
locally.

This includes:

- The contents of the files you open (CSV, Parquet, JSON, SQLite, and
  others)
- The database credentials you enter when connecting to a remote source
- Your data model, measures, and report definitions
- The reports you build

None of this is transmitted to us, because we have no service that receives
it.

## What leaves your device

Only what is required to load the application itself:

- The application files (HTML, JavaScript, stylesheets, and the WebAssembly
  module) are requested from wherever you are running or hosting OpenDV. If
  you use a hosted deployment, that host serves these files and may keep
  ordinary server logs.
- If you connect to a **remote database**, your browser connects to that
  database directly where the browser permits it. Your credentials go to that
  database, not to us. Where a browser's security model requires a proxy -
  most commonly for PostgreSQL and MySQL, which browsers cannot connect to
  directly - the proxy belongs to the deployment you are using, and that
  deployment's operator, not to us.
- If you use a hosted deployment, that operator's infrastructure sees the
  requests it serves, including your IP address, in ordinary web server logs.

If you are running a self-hosted deployment, you are the operator of that
deployment, and its logging and privacy practices are yours.

## Local storage

OpenDV stores data that lets the application work offline and remember your
workspace:

- Application cache, for offline use
- Locally stored projects and workspace state

This storage is **on your device**, in your browser's own storage. It is not
transmitted. Clearing your browser's site data removes it.

## Cookies

OpenDV does not set tracking cookies, advertising cookies, or analytics
cookies. If a future version needs a cookie for a strictly functional
purpose, it will be documented here before it ships.

## Third parties

OpenDV does not send your data to third parties. Its dependencies are
open-source libraries that run locally; they are not analytics or advertising
services.

If you connect to a third-party service - a database, an object store, an
API - that service's own privacy policy applies to that connection. OpenDV
does not mediate it beyond what your browser and that service require.

## Children

OpenDV is a developer and analyst tool, not directed at children. It does not
know who uses it and collects nothing about anyone.

## Changes

If this policy changes, the change will be committed to the repository with
the updated date at the top. Material changes will also be noted in the
release notes.

## Contact

For a privacy question or a request, open an issue on the
[project repository](https://github.com/lendradev/opendv/issues). For a
privacy report that should not be public, use GitHub's private vulnerability
reporting on that repository.

## Scope

This policy describes the OpenDV software as distributed in this repository.
It does not describe any hosted deployment operated by a third party - if
someone else hosts OpenDV for you, their operator is responsible for their
own deployment, and their terms apply to you as their user.
