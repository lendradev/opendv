# Open Data Visualizer

Open-source desktop application for exploring and visualizing your own data.
Connect a local file or a database, build a model, write measures, and compose
interactive reports - a self-hosted, privacy-first alternative in the spirit of
Power BI Desktop.

**Status: early development.** The application is not usable yet. See
[Status](#status) below.

## Why

Power BI Desktop is powerful but closed-source, cloud-tied, and expensive at
scale. Tableau Public uploads your data somewhere you did not choose. Metabase
and Superset are server-first, which is the wrong shape for someone who wants
to open a `.sqlite` file and explore it without a Docker stack.

OpenDV is local-first: your data stays on your machine, no account required,
no telemetry.

## Design principles

- **Local-first.** Files and databases are read in place. No data leaves the
  machine.
- **Open format.** Projects are plain, inspectable files, not a proprietary
  binary container.
- **Engine first.** Analytics correctness (join semantics, aggregation,
  time intelligence) is not a chart-drawing problem.
- **Composable.** Real connectors, real transforms, real measures - not a
  wrapper around a static chart library.
- **Open source from day one.** No "enterprise edition" split later.

## Features

Planned, in rough order of delivery:

- Connect to local files and databases
- Data model with relationships and measures
- A visual canvas with interactive charts
- Filtering, slicers, and drill-down
- Save and reopen projects

The feature set is still being defined. See [Status](#status).

## Install

Not released yet. When a build is published, this section will cover the
packages and the steps for each platform.

Building from source (Linux) will look roughly like this:

```bash
git clone https://github.com/lendradev/opendv.git
cd opendv
source tool/env.sh
flutter pub get
flutter run -d linux
```

## Usage

Not released yet. This section will cover opening a data source, building a
model, and composing a report.

## Status

| Area | Status |
|---|---|
| Desktop shell | decided: Flutter |
| Core architecture | decided |
| Data / query engine | in progress |
| Formula language | in progress |
| Application | not started |

The project is at the planning and architecture stage. Design documents are
kept outside the repository while the design is still moving; user-facing
documentation lands here as the implementation does.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
