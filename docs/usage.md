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
2. Choose **Open a data file** and pick a file from your device.

A CSV file, or a JSON file that holds an array of objects with the same
keys, is read as a table. A JSON file that is not of that shape is refused
with a message that says so, rather than being turned into something that
looks like a table.

A Parquet file cannot be read by this build. The reader it needs is
fetched from another host, and this application makes no connection to any
host but its own. Opening one says so and says what to do instead.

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

The slot decides how a field is used, not the other way around. The same
visual works against any data because it binds to slots rather than to
concrete columns.

To change what a visual shows:

1. Select the visual on the canvas.
2. Use the panel on the right. Each slot lists the fields you can put in it.
3. Pick a field. The visual is re-run against your data.

Selecting a visual does not re-read your file, and changing the layout does
not re-run any query.

## Putting a field in a slot

A field reaches a slot in two ways, and both do the same thing:

- **Drag it.** Press a field in the list on the left and drop it on the slot
  on the right. The slot lights up while a field is over it.
- **Pick it, then click the slot.** Select a field with a click or with the
  keyboard, then click the slot. The slot you click is the one that fills.

Dragging is faster once you know it. Picking and clicking works everywhere
dragging does, including on a touch screen and with the keyboard.

## Adding and removing visuals

The toolbar above the canvas holds the kinds of visual you can add. A new
visual is bound to the fields that suit it, so it shows something straight
away: a column of text goes on the axis and a number goes on the value.

To remove a visual, select it and use the bin button on the card, or the
**Remove** button in the toolbar.

## Arranging the canvas

The canvas is a grid, and a report can be laid out on it.

- **Move a visual.** Press the grip in the top right of its card and drag.
- **Resize a visual.** Select it and drag the handle in its bottom right
  corner. A visual is at least two cells wide and two cells tall.
- **Move it with the keyboard.** Select the visual and press the arrow
  keys. The arrow keys move the selected visual one cell at a time.
- **Remove the selection.** Click the empty canvas.

A visual that is dropped on top of another one pushes the other one down,
so two charts never hide each other. The place a visual takes is kept with
the report, so it is still there when you come back.

## Taking a change back

Every change to a report can be taken back, and a change taken back can be
made again.

- **Undo** is `Ctrl+Z` (`Cmd+Z` on macOS).
- **Redo** is `Ctrl+Shift+Z` (`Cmd+Shift+Z` on macOS).
- The undo and redo buttons in the header do the same thing, and they are
  greyed out when there is nothing to take back or to make again.

Running a query is not a change, so it does not fill the history. Moving or
resizing a visual is a change, so it can be taken back like any other.

## Your report is kept

The report is written down in your browser as you work, and it is still there
when you close the tab and come back - including with no network at all.

## More than one report

You can keep more than one report, so two datasets can be worked on side by
side.

- The list in the header says which report is open. Pick another one from it
  and the report you were on is kept.
- **New report** starts an empty report and opens it. The report you were on
  is not thrown away.
- A report is named after the file it was made from.
- Every report keeps its own model, visuals, filters and files.

Opening a report reads its files back into the engine, so the first moment
after the switch can take a moment.

## Working with the model

The **Model** panel shows how the tables relate and which measures exist. A
relationship also says which way a filter travels: from the one side of the
relationship to the many side always, and the other way only when the
relationship is set to allow it.

A measure is a named formula, evaluated against the rows that survive the
current filters. Measures are computed when a query runs, not when the file
is read, so a measure always reflects the filters that are in effect.

## Writing a measure

Open the **Model** panel, choose **New measure**, and give the measure a
name and a formula. A measure that cannot be read is refused with a message
that says why, before it is added.

The formula language is OpenDV's own. It is small, and it is not a dialect
of anything else.

**Aggregating over rows**

| Function | Answers |
|---|---|
| `SUM(column)` | the total |
| `AVG(column)` | the average |
| `MIN(column)` | the smallest |
| `MAX(column)` | the largest |
| `COUNT(column)` | how many rows hold a value |
| `COUNTROWS()` | how many rows there are |
| `DISTINCTCOUNT(column)` | how many different values there are |

**Arithmetic**

`+`, `-`, `*`, `/`, `%` and `^` work as they do in ordinary arithmetic.
`^` raises a number to another. `&` joins two pieces of text. A
parenthesised group is evaluated first.

```
SUM(Amount) * 0.2
```

**Comparing**

`=`, `!=`, `<`, `<=`, `>`, `>=` compare two values and answer true or
false.

```
Amount > 1000
```

**Choosing**

| Function | Answers |
|---|---|
| `IF(condition, then, otherwise)` | one value or the other |
| `AND(a, b)` | true when both are true |
| `OR(a, b)` | true when either is true |
| `NOT(a)` | true when `a` is false |

**Dates and durations**

| Function | Answers |
|---|---|
| `DATE(year, month, day)` | a date |
| `DURATION(days, hours, minutes)` | a length of time |
| `BLANK` | the value of a row that has none |

**Asking about a date**

| Function | Answers |
|---|---|
| `YEAR(date)` | the year the date falls in |
| `MONTH(date)` | the month, January being 1 |
| `DAY(date)` | the day of the month |
| `QUARTER(date)` | the quarter, the first being January to March |
| `WEEKDAY(date)` | the day of the week, Sunday being 1 |

**Moving and counting dates**

| Function | Answers |
|---|---|
| `DATEADD(interval, count, date)` | the date moved by that many intervals |
| `DATEDIFF(interval, start, end)` | how many intervals lie between the two dates |
| `DATETIME(year, month, day)` | a date |

The interval is one of `year`, `quarter`, `month`, `week`, `day`, `hour`,
`minute` or `second`, written in quotes.

```
DATEDIFF("month", DATE(2024,1,1), DATE(2024,3,15))
```

A month is a place on the calendar, so the months between two dates are
counted by the month they fall in: March is two months after January,
however the days fall. A week is a length of seven days, so the weeks
between two dates are counted in whole weeks.

A date that falls on a day the month does not have is refused, and so is
a year the calendar cannot hold.

**Values**

`TRUE` and `FALSE` are the two logical values. `NOT` turns one into the
other.

A measure names its columns by their bare name when the model holds one
column of that name. When two tables hold a column of the same name, the
formula has to say which one: `Amount` is not enough, `Sales.Amount` is.

## Your data

The analysis runs in your browser. Files you open and databases you connect to
are read locally and are never sent to a server. Database credentials you
enter stay in your browser.

The [Privacy Policy](../PRIVACY.md) covers this in detail. If you are using a
hosted deployment rather than running it yourself, the operator of that
deployment is the one serving you, and their terms apply.

Open Data Visualizer is an independent project and is not affiliated with,
endorsed by, or sponsored by Microsoft.
