# Open Data Visualizer

Open-source application for exploring and visualizing your own data. Open a
file or point at a database, build a model, write measures, and compose
interactive reports - an alternative in the spirit of Power BI Desktop.

**Status: early development.** The application is not usable yet. See
[Status](#status) below.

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

Planned, in rough order of delivery:

- Open local files (CSV, Parquet, JSON, SQLite) and connect to databases
- Data model with relationships and measures
- A visual canvas with interactive charts
- Filtering, slicers, and drill-down
- Save and reopen projects

The feature set is still being defined. See [Status](#status).

## Install

Not released yet. When a build is published, this section will cover the
packages and the steps for each platform.

Running from source will look roughly like this:

```bash
git clone https://github.com/lendradev/opendv.git
cd opendv
npm install
npm run dev
```

The application is then reachable on the local development server.

## Usage

Not released yet. This section will cover opening a data source, building a
model, and composing a report.

## Status

| Area | Status |
|---|---|
| Application shape | decided: browser-based, installable, offline-capable, any OS |
| Core architecture | decided |
| Data engine | in progress |
| Formula language | in progress |
| Implementation | not started |

The project is at the planning and architecture stage. Design documents are
kept outside the repository while the design is still moving; user-facing
documentation lands here as the implementation does.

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
"Microsoft Power BI", "Power BI", "Fluent", and "Fluent UI" are trademarks of
the Microsoft group of companies. Other product and company names mentioned
may be trademarks of their respective owners.

OpenDV is built in part with [Fluent UI](https://github.com/microsoft/fluentui),
an MIT-licensed open-source project maintained by Microsoft. Use of Fluent UI
does not imply any affiliation with or endorsement by Microsoft.

## License

[MIT](LICENSE)
