---
title: "Installing Open Data Visualizer"
date: 2026-12-10
status: draft
---

# Installing Open Data Visualizer

OpenDV is not released yet. This page describes how to get a running copy
today, and what the install will look like once there is a release.

## Requirements

A modern browser. The data engine runs in the browser, so the browser is the
runtime - there is no operating system to install on.

Any current browser on any operating system works: Chrome, Edge, Firefox, or
Safari, on Linux, macOS, Windows, or mobile. Where a feature needs a specific
browser capability, the application says so rather than failing silently.

There is no database to install, no server to configure, and nothing to run
except the application itself.

## Run from source

```bash
git clone https://github.com/lendradev/opendv.git
cd opendv
npm install
npm run dev
```

The application is then reachable on the local development server.

## Build the static export

The application ships as static files. Nothing on the server runs the
application; the browser does.

```bash
npm run build
npm start
```

`npm run build` writes the export to `out/`. `npm start` serves it on
`http://127.0.0.1:3000`; set `PORT` to serve it elsewhere.

The export carries the licence notices of the software it ships, in
`out/licences/`. Keep that directory when you deploy it: the type faces
are under the SIL Open Font License and the chart engine under the Apache
License, and both ask that the notice travels with the software.

## Run it as a container

The repository carries a Dockerfile that builds the export and serves it
with nginx as an unprivileged user:

```bash
docker compose up --build
```

It is then reachable on `http://127.0.0.1:8080`. The container runs as an
unprivileged user with no capabilities, a read-only filesystem, and a small
temporary filesystem, and it publishes its port on the loopback interface
only.

## Use it as an installed app

OpenDV is installable. Once released, a browser will offer to install it, and
it will behave like a regular application: its own window, its own icon in
the launcher, and no browser tabs.

Installing needs a secure origin, which means `https://` or `localhost`. A
deployment served over plain HTTP cannot be installed, and the browser will
not offer it.

It also works offline. Once loaded, the application keeps working without a
network connection, including the analysis itself. The WebAssembly engine is
around 40 MB and is fetched the first time you open a file, so the first
visit needs a network connection and later visits do not.

[usage.md](usage.md) describes how to install it on each platform.

## Host it yourself

If you would rather run it on your own machine or server than use a hosted
service, the application can be built for static hosting and served from any
web server, or packaged as a container image.

The application sends the files you open nowhere, and it makes no
connection to any host but its own. That is stated by a content security
policy, which the page carries with it so that it holds however the export
is served. The page cannot say anything about how it is framed, so if you
serve it yourself you can add that yourself as well:

| Server | What to add |
|---|---|
| nginx | `add_header Content-Security-Policy "<the policy>" always;` |
| Apache | `Header always set Content-Security-Policy "<the policy>"` |
| Caddy | `header Content-Security-Policy "<the policy>"` |

The policy the project uses is in `src/lib/security/policy.txt` in the
repository, and the header the container sends is the whole of it.

## Supported platforms

The application runs in a browser, so it works on every operating system
that has a current browser: Linux, macOS, Windows, and mobile. Installing it
as an app is available wherever the browser supports installation.

Development and automated testing currently target Linux only. The other
platforms are not exercised locally, so platform-specific issues may not be
caught before a release.

## Troubleshooting

**The page loads but the data engine fails to start.** The engine is a
WebAssembly module served alongside the application. A network or content
security policy that blocks the asset will stop it from loading. Check the
browser console.

**A large file will not open.** The engine reads local files into the
browser's memory. Very large files may exhaust the browser's memory limit
before the engine does. Smaller, columnar formats such as Parquet are much
cheaper than CSV for the same data.

**The app will not load offline on the first visit.** The offline copy exists
after the first successful load.
