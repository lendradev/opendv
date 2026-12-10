---
title: Using Open Data Visualizer
date: 2026-12-10
status: draft
---

# Using Open Data Visualizer

OpenDV is not released yet, so there is no application to drive yet. This page
describes the intended workflow, so you know what to expect.

## The shape of the app

OpenDV has three panels, and the model is the part that matters:

- **Data.** Where the data comes from, and how it is shaped.
- **Model.** Tables, how they relate, and the measures computed over them.
- **Report.** The canvas where visuals are placed and arranged.

The three are kept separate on purpose. Changing the model does not require
redoing the report, replacing a visual does not require rebuilding the model,
and rearranging the canvas touches neither.

## Intended workflow

### 1. Connect to a data source

OpenDV reads data in place, from local files and from databases. Nothing is
uploaded and no account is needed.

### 2. Shape the data

Transformations are applied in a pipeline you can inspect and edit, rather than
hidden in a generated file.

### 3. Build the model

Declare tables and how they relate. Define measures for the values you care
about, so a number is computed once and reused everywhere.

### 4. Compose the report

Place visuals on the canvas. Each visual binds to fields from the model, so
the same visual works against a different source without being rewritten.

### 5. Filter and interact

Slicers write into a filter context that propagates across the model according
to its relationships. Cross-filtering, drill-down, and drill-through follow
from that rather than being wired up per visual.

### 6. Save the project

A project is a set of plain, inspectable files. It can be diffed, reviewed,
and kept in version control.

## Project files

A project is a directory of readable files: the data model, the report
definitions, and the canvas layout. It is not a proprietary binary, so you can
open it in a text editor and see exactly what it contains.

## Status of this page

This describes the intended behaviour. The wording will change as the
implementation settles, and details will be wrong until the corresponding
feature actually ships.

See [install.md](install.md) to get a running copy.

## Your data

The analysis runs in your browser. Files you open and databases you connect to
are read locally and are never sent to a server. Database credentials you
enter stay in your browser.

The [Privacy Policy](../PRIVACY.md) covers this in detail. If you are using a
hosted deployment rather than running it yourself, the operator of that
deployment is the one serving you, and their terms apply.

Open Data Visualizer is an independent project and is not affiliated with,
endorsed by, or sponsored by Microsoft.
