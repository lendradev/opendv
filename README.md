# Open Data Visualizer

Open-source application for exploring and visualizing your own data. Open a
file, build a model, write measures, and compose reports - an alternative in
the spirit of Power BI Desktop.

**Status: in development.** The application works, but it is not finished.
See [Status](#status) below.

## Why

Power BI Desktop is powerful but closed-source, cloud-tied, and expensive at
scale. Tableau Public uploads your data somewhere you did not choose.

OpenDV runs in your browser and keeps your data on your own machine. Nothing
is uploaded. It installs like an app, works offline, and runs on any operating
system that has a current browser. You can host it yourself if you would
rather not use a hosted service.

## Design principles

- **Your data stays yours.** The analysis runs in the browser. Your files are
  read locally and never sent to a server.
- **Open format.** Projects are plain, inspectable files, not a proprietary
  binary container.
- **Engine first.** Analytical correctness (join semantics, aggregation,
  time intelligence) is not a chart-drawing problem.
- **Composable.** Real connectors, real transforms, real measures - not a
  wrapper around a static chart library.
- **Open source from day one.** No "enterprise edition" split later.

## Features

What works today:

- Open a CSV or JSON file, read it in the browser, and keep it on your own device
- A data model with tables, relationships, and measures written in OpenDV's
  own formula language
- A canvas of bar, line, pie, and table visuals, bound to named slots by
  dragging a field onto a slot
- A canvas you can arrange: move a visual, resize it, and place it where
  you want it
- Filters that narrow every visual on the canvas at once
- Undo and redo, and a report that is still there when the tab is reopened
- More than one report, kept side by side
- Installs as an app and keeps working with no network at all

Still to come: more file formats and database connections, drill-down,
time intelligence, and projects on disk.

## Install

Not released yet. When a build is published, this section will cover the
packages and the steps for each platform.

Running from source:

```bash
git clone https://github.com/lendradev/opendv.git
cd opendv
npm install
npm run dev
```

The application is then reachable on the local development server. To build
the static export the way a deployment serves it:

```bash
npm run build
npm start
```

See [install.md](docs/install.md) for the full guide.

## Usage

[usage.md](docs/usage.md) covers opening a file, building a model, placing
visuals, and taking a change back.

## Status

| Area | Status |
|---|---|
| Application shape | done: browser-based, installable, offline-capable, any OS |
| Core architecture | done |
| Data engine | working: CSV and JSON in, grouped and aggregated out |
| Formula language | working: measures compile to SQL |
| Canvas | working: bar, line, pie, table |
| Connections, drill-down, time intelligence | not started |

The application is usable for exploring a data file. It is not finished, and
it is not released.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and
[PROVENANCE.md](PROVENANCE.md).

## Privacy and terms

OpenDV processes your data in your browser and never sends it to us. See the
[Privacy Policy](PRIVACY.md).

[Terms of Service](TERMS.md) · [Privacy Policy](PRIVACY.md)

## Relationship to other products

Open Data Visualizer is an independent, open-source project. It is not
affiliated with, endorsed by, or sponsored by Microsoft.

"Microsoft Power BI" is used here only to describe what this project is
comparable to. OpenDV is not affiliated with, endorsed by, sponsored by, or
derived from Microsoft Power BI or any other Microsoft product. "Microsoft",
"Microsoft Power BI", and "Power BI" are trademarks of the Microsoft group of
companies. Other product and company names mentioned may be trademarks of
their respective owners.

## License

[MIT](LICENSE)
