---
title: Using Open Data Visualizer
date: 2026-12-11
status: draft
---

# Using Open Data Visualizer

OpenDV runs entirely in your browser. Nothing is uploaded, and no account is
needed.

## Installing it

OpenDV is a web application that can be installed on your device. Once
installed it opens in its own window and keeps working without a network
connection.

- **Chrome or Edge on desktop.** Open the site, then choose **Install** in the
  toolbar, or use the install button in the application header.
- **Android.** Open the site in Chrome and use **Add to Home screen**.
- **iOS and iPadOS.** Open the site in Safari and use **Share → Add to Home
  Screen**.

Installing needs a secure origin: `https://`, or `localhost` during
development. See [install.md](install.md) for running it yourself.

## The shape of the app

OpenDV has three panels, and the model is the part that matters:

- **Data.** Where the data comes from, and how it is shaped.
- **Model.** Tables, how they relate, and the measures computed over them.
- **Report.** The canvas where visuals are placed and arranged.

The three are kept separate on purpose. Changing the model does not require
redoing the report, replacing a visual does not require rebuilding the model,
and rearranging the canvas touches neither.

## Opening a file

1. Choose **Data** in the toolbar.
2. Choose **Open a CSV file** and pick a file from your device.

The file is read in the browser tab. It is never sent anywhere.

The first file you open starts the analysis engine, which downloads about
40 MB of WebAssembly. That happens once, and the result is kept on your
device, so the next file opens straight away - including with no network at
all.

## Building a visual

A visual is a specification: it names a kind of chart and says which fields
fill which slots.

| Slot | What it does |
|---|---|
| Axis | Groups the rows. One group per bar, point, or slice. |
| Value | Aggregates the rows. Each group gets one number. |
| Series | Splits the rows into several lines, bars, or slices. |
| Tooltip | Adds fields to the tooltip without changing the shape. |

The slot decides how a field is used, not the other way around. The same
visual works against any data because it binds to slots rather than to
concrete columns.

To change what a visual shows:

1. Select the visual on the canvas.
2. Use the panel on the right. Each slot lists the fields you can put in it.
3. Pick a field. The visual is re-run against your data.

Selecting a visual does not re-read your file, and changing the layout does
not re-run any query.

## Working with the model

The **Model** panel shows how the tables relate and which measures exist. A
relationship also says which way a filter travels: from the one side of the
relationship to the many side always, and the other way only when the
relationship is set to allow it.

A measure is a named formula, evaluated against the rows that survive the
current filters. Measures are computed when a query runs, not when the file
is read, so a measure always reflects the filters that are in effect.

## Your data

The analysis runs in your browser. Files you open and databases you connect to
are read locally and are never sent to a server. Database credentials you
enter stay in your browser.

The [Privacy Policy](../PRIVACY.md) covers this in detail. If you are using a
hosted deployment rather than running it yourself, the operator of that
deployment is the one serving you, and their terms apply.

Open Data Visualizer is an independent project and is not affiliated with,
endorsed by, or sponsored by Microsoft.
