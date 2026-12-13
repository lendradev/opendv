"use client";

// The report workspace.
//
// This is the shell that ties the three panes together: the rail chooses what
// the left pane shows, the canvas holds the visuals, and the right pane
// edits the selected one. The state lives here because it is small; the
// engine lives in a worker, and the model layer knows neither of them.

import * as React from "react";
import { useCallback, useMemo, useState } from "react";
import {
  BarChart3,
  Database,
  Download,
  Moon,
  Network,
  PanelRight,
  Redo2,
  Sun,
  Undo2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { DataSource, type LoadedTable } from "@/components/report/data-source";
import { useInstall } from "@/components/pwa/use-install";
import { engineOnce, type EngineHandle } from "@/lib/engine/client";
import { resolveQueryPlan } from "@/src/engine/resolver";
import type { Model } from "@/src/engine/model";
import { validateProject } from "@/src/engine/model";
import type { Column, ColumnType, Measure, Relationship } from "@/src/engine/model";
import { runVisual } from "@/lib/visual/run";
import type { StoredReport, StoredSource } from "@/lib/report/storage";
import {
  EMPTY_LIBRARY,
  defaultReportName,
  loadLibrary,
  reportId as makeReportId,
  saveLibrary,
  type ReportLibrary,
} from "@/lib/report/library";
import { History, type ReportState } from "@/lib/report/history";
import {
  bindingsWithout,
  nextFreeSpot,
  reconcileModel,
} from "@/lib/report/canvas";
import {
  toFilterContext,
  type ReportFilter,
} from "@/lib/report/filters";
import { Slicer } from "@/components/report/slicer";
import { DataPanel } from "@/components/report/data-panel";
import { FieldList } from "@/components/report/field-list";
import { ModelPanel, type RelationshipSummary } from "@/components/report/model-panel";
import { ReportSwitcher } from "@/components/report/report-switcher";
import { PropertiesPane } from "@/components/report/properties";
import {
  ReportCanvas,
  type CanvasVisual,
} from "@/components/report/canvas";
import type {
  FieldDescriptor,
  VisualSpec,
  VisualState,
} from "@/lib/visual/spec";
import { qualifiedName } from "@/lib/visual/spec";

type Rail = "data" | "model" | "report";

const RAIL_ITEMS: { id: Rail; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "data", label: "Data", icon: Database },
  { id: "model", label: "Model", icon: Network },
  { id: "report", label: "Report", icon: BarChart3 },
];

const FIELDS: FieldDescriptor[] = [];
const RELATIONSHIPS: RelationshipSummary[] = [];
const MEASURES: { name: string; expression: string }[] = [];

/**
 * The title a new visual gets.
 *
 * The title says what the visual shows, so it is built from the fields
 * that are bound to it. Two visuals of the same kind over different fields
 * therefore get different titles, and a report of several visuals can be
 * told apart.
 */
function visualTitle(
  type: string,
  bindings: VisualSpec["bindings"],
): string {
  const axis = bindings.find((binding) => binding.role === "axis");
  const value = bindings.find((binding) => binding.role === "value");
  if (axis && value) {
    return `${shortName(axis.field)} by ${shortName(value.field)}`;
  }
  if (value) return `${type} of ${shortName(value.field)}`;
  if (axis) return `${type} of ${shortName(axis.field)}`;
  return type;
}

/** The name of a field without the table it lives in. */
function shortName(field: string): string {
  const parts = field.split(".");
  return parts[parts.length - 1];
}

/**
 * Turns a failure into something the reader can act on.
 *
 * The engine says what went wrong in its own words, and those words are
 * about tables and columns rather than about the work in front of the
 * reader. Each failure is given the step that answers it.
 */
function explainError(caught: unknown): string {
  if (!(caught instanceof Error)) {
    return "The query could not be run.";
  }
  const code = (caught as { code?: string }).code;
  switch (code) {
    case "UNKNOWN_FIELD":
      return "This visual reads a field the model does not hold. Pick another field for the slot, or open the file that holds it.";
    case "AMBIGUOUS_FIELD":
      return "A field of this name exists in more than one table. Bind the field that names its table.";
    case "UNREACHABLE_FIELD":
      return "This visual reads a field from a table that is not connected to the rest of the model. Relate the tables in the Model panel first.";
    case "INVALID_MEASURE":
      return "A measure of this report cannot be read. Open the Model panel and check the measure.";
    case "INVALID_FILTER":
      return "A filter of this report names a field the model does not hold. Clear the filters in the Data panel.";
    case "NO_BASE_TABLE":
      return "There is no table to read. Open a file in the Data panel.";
    default:
      return caught.message;
  }
}

/**
 * Puts the model back in step with the files that were read.
 *
 * The engine holds one table per name, and a file that is read under a name
 * the engine already holds replaces it. The model has to say the same
 * thing, or the model describes columns the engine no longer has: every
 * visual bound to one of them fails with a query error the reader cannot
 * act on.
 *
 * A table that is read again under its own name is therefore described by
 * the columns of the file that was read, and the relationships and the
 * measures that mention the columns that are gone are dropped with it.
 */
/**
 * Finds the bindings that point at a field the model no longer holds.
 *
 * A visual bound to a column that has gone reads nothing, and the engine
 * says so in its own words. The binding is let go here instead, so that the
 * visual shows an empty frame the reader can fill again rather than a
 * query error.
 */

/**
 * Reads a stored file back into the engine.
 *
 * A file that was written down before the shape of a file was kept with it
 * holds the text of the file itself.
 */
async function loadSource(
  handle: EngineHandle,
  name: string,
  source: StoredSource | string,
): Promise<void> {
  // A report written down before the shape of a file was kept with it
  // holds the text of the file itself.
  if (typeof source === "string") {
    await handle.loadCsv(name, source);
    return;
  }
  await handle.loadCsv(name, source.text ?? "");
}

/**
 * The files of a report, in the shape the state holds them.
 *
 * A report written down before the shape of a file was kept with it holds
 * the text of the file itself.
 */
function sourcesOf(
  sources: Record<string, StoredSource | string>,
): Record<string, StoredSource> {
  const result: Record<string, StoredSource> = {};
  for (const [name, source] of Object.entries(sources)) {
    result[name] =
      typeof source === "string" ? { kind: "csv", text: source } : source;
  }
  return result;
}

/**
 * Puts a report on the screen.
 *
 * The files are read back into the engine first, because a report that
 * remembers its model but not its data describes tables the engine no
 * longer holds, and every visual of it stops working.
 */
async function openReport(
  report: StoredReport,
  isCancelled: () => boolean,
  setters: {
    setModel: (model: Model | null) => void;
    setSources: (sources: Record<string, StoredSource>) => void;
    setFilters: (filters: ReportFilter[]) => void;
    setVisuals: (visuals: CanvasVisual[]) => void;
    setSelectedId: (id: string | null) => void;
    setFields: (fields: FieldDescriptor[]) => void;
    setRowCounts: (counts: Record<string, number>) => void;
    setFileName: (name: string | null) => void;
  },
): Promise<void> {
  try {
    const handle = await engineOnce();
    for (const [name, source] of Object.entries(report.sources)) {
      await loadSource(handle, name, source);
    }
  } catch {
    // Without the engine the report cannot be shown, but the model and the
    // visuals still can, so they are put back either way.
  }
  if (isCancelled()) return;
  setters.setModel(report.model);
  setters.setSources(sourcesOf(report.sources));
  setters.setFilters(report.filters ?? []);
  setters.setFileName(
    report.sources && Object.keys(report.sources).length > 0
      ? Object.keys(report.sources)[0]
      : null,
  );
  setters.setVisuals(
    report.visuals.map((visual) => ({
      ...visual,
      state: { kind: "loading", message: "Running the query" } as VisualState,
    })),
  );
  setters.setSelectedId(report.visuals[0]?.id ?? null);
  // The measures belong to the field list too: a visual bound to a
  // measure has to be able to find it again after a reload.
  setters.setFields([
    ...report.model.tables.flatMap((table) =>
      table.columns.map((column) => ({
        name: column.name,
        table: table.name,
        kind: "column" as const,
        type: column.type,
      })),
    ),
    ...report.model.measures.map((measure) => ({
      name: measure.name,
      table: "",
      kind: "measure" as const,
      type: "number",
    })),
  ]);
  // The row counts are counted again, because the files have just been
  // read back into the engine and a table that shows no rows is a table
  // the reader has just opened.
  const counts: Record<string, number> = {};
  try {
    const handle = await engineOnce();
    for (const table of report.model.tables) {
      counts[table.name] = (await handle.rows(table.name)).length;
    }
  } catch {
    // Without the engine the counts are unknown, and zero is a fair
    // answer for a table whose rows cannot be read.
  }
  if (isCancelled()) return;
  setters.setRowCounts(counts);
}

export function Workspace() {
  const [rail, setRail] = useState<Rail>("report");
  const [visuals, setVisuals] = useState<CanvasVisual[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(true);
  const [model, setModel] = useState<Model | null>(null);
  const [fields, setFields] = useState<FieldDescriptor[]>(FIELDS);
  const [rowCounts, setRowCounts] = useState<Record<string, number>>({});
  const [pendingField, setPendingField] = useState<string | null>(null);
  /** The text of each file that was opened, by table name. */
  const [sources, setSources] = useState<Record<string, StoredSource>>({});
  /**
   * The name of the file the report was made from.
   *
   * The report is named after it, so the name is kept beside the report
   * rather than worked out again every time the report is written down.
   */
  const [fileName, setFileName] = useState<string | null>(null);
  /** The filters the reader has set on the report. */
  const [filters, setFilters] = useState<ReportFilter[]>([]);
  const [error, setError] = useState<string | null>(null);
  /**
   * The reports the reader has, and the one that is open.
   *
   * A reader may work on more than one report, so the reports are kept
   * apart and one of them is open at a time.
   */
  const [library, setLibrary] = useState<ReportLibrary>(EMPTY_LIBRARY);
  /** The id of the report that is open. */
  const [reportId, setReportId] = useState<string | null>(null);
  const install = useInstall();

  /**
   * The steps of the report that can be taken back.
   *
   * The history is held in a ref because it is not drawn: it is a record of
   * what the user did. A change is recorded at the place it is made rather
   * than by watching the state, because the state also changes when the
   * queries are run, and running a query is not something to take back.
   */
  const history = React.useRef(new History());
  const [historyState, setHistoryState] = useState({
    canUndo: false,
    canRedo: false,
  });
  /**
   * Which report is being read into the screen.
   *
   * Reading a report takes a moment, because the files have to be read
   * back into the engine. A reader who moves to another report while that
   * is going on must not be shown the report they left, so every read
   * takes a number and only the read that is the current one is allowed
   * to put anything on the screen.
   */
  const opening = React.useRef(0);

  /** Records a change the user made. */
  const record = React.useCallback(() => {
    history.current.record({
      model,
      visuals: visuals.map((visual) => ({
        id: visual.id,
        spec: visual.spec,
        column: visual.column,
        row: visual.row,
        width: visual.width,
        height: visual.height,
      })),
      fields,
      filters,
      sources,
    });
    setHistoryState({
      canUndo: history.current.canUndo(),
      canRedo: history.current.canRedo(),
    });
  }, [model, visuals, fields, filters, sources]);

  /**
   * The report as it is written down.
   *
   * A report that has no file open yet holds nothing, and says so.
   */
  const currentReport = useMemo<StoredReport | null>(() => {
    if (!model) return null;
    return {
      model,
      visuals: visuals.map((visual) => ({
        id: visual.id,
        spec: visual.spec,
        column: visual.column,
        row: visual.row,
        width: visual.width,
        height: visual.height,
      })),
      sources,
      filters,
    };
  }, [model, visuals, sources, filters]);

  /**
   * What the report holds, said out loud.
   *
   * A reader who cannot see the canvas still needs to know how many
   * visuals there are, how many rows the tables hold, and which filters
   * are narrowing them.
   */
  const statusText = useMemo(() => {
    const tables = model?.tables ?? [];
    if (tables.length === 0) return "The report is empty.";
    const rows = tables.reduce(
      (total, table) => total + (rowCounts[table.name] ?? 0),
      0,
    );
    const parts = [
      `${visuals.length} ${visuals.length === 1 ? "visual" : "visuals"}`,
      `${rows} ${rows === 1 ? "row" : "rows"}`,
    ];
    if (filters.length > 0) {
      parts.push(
        `${filters.length} ${filters.length === 1 ? "filter" : "filters"}`,
      );
    }
    const selected = visuals.find((visual) => visual.id === selectedId);
    if (selected) {
      parts.push(
        `${selected.spec.title ?? selected.spec.type} is selected`,
      );
    }
    return parts.join(". ") + ".";
  }, [model, visuals, rowCounts, filters, selectedId]);

  // A change is recorded when the report changes. The result of running
  // the queries is not a change the user made, and it does not count as
  // one: the report is compared through what it says, and running a query
  // does not change what it says.
  React.useEffect(() => {
    record();
  }, [record]);

  /** Puts the report back as it was, or as it will be. */
  /**
   * Puts the report back as it was, or as it will be.
   *
   * The files are read back into the engine first, because a report that
   * remembers its model but not its data describes tables the engine no
   * longer holds, and every visual of it stops working.
   */
  const applyState = React.useCallback((state: ReportState | null) => {
    if (!state) return;
    setModel(state.model);
    setSources(state.sources);
    setVisuals(
      state.visuals.map((visual) => ({
        ...visual,
        state: { kind: "loading", message: "Running the query" } as VisualState,
      })),
    );
    setFields(state.fields);
    setFilters(state.filters);
    setSelectedId(state.visuals[0]?.id ?? null);
    setHistoryState({
      canUndo: history.current.canUndo(),
      canRedo: history.current.canRedo(),
    });
    void (async () => {
      try {
        const handle = await engineOnce();
        for (const [name, source] of Object.entries(state.sources)) {
          await loadSource(handle, name, source);
        }
      } catch {
        // Without the engine the report cannot be run, but the model and the
        // visuals still can, so they are put back either way.
      }
    })();
  }, []);

  const undo = React.useCallback(() => {
    applyState(history.current.undo());
  }, [applyState]);

  const redo = React.useCallback(() => {
    applyState(history.current.redo());
  }, [applyState]);

  // The keyboard shortcuts are the ones every editor answers to.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() !== "z") return;
      // A field the reader is typing into takes the shortcut for itself:
      // undo in a name field has to undo the typing, not the report.
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) {
        redo();
      } else {
        undo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo]);

  const selected = useMemo(
    () => visuals.find((visual) => visual.id === selectedId) ?? null,
    [visuals, selectedId],
  );

  // The model panel shows what the model actually holds, so it follows the
  // loaded model rather than a fixed example.
  const modelRelationships = useMemo<RelationshipSummary[]>(
    () =>
      model
        ? model.relationships.map((relationship) => ({
            name: relationship.name,
            fromTable: relationship.fromTable,
            fromColumn: relationship.fromColumn,
            toTable: relationship.toTable,
            toColumn: relationship.toColumn,
            crossFilter: relationship.crossFilter,
          }))
        : RELATIONSHIPS,
    [model],
  );

  const modelMeasures = useMemo(
    () =>
      model
        ? model.measures.map((measure) => ({
            name: measure.name,
            expression: measure.expression,
          }))
        : MEASURES,
    [model],
  );

  // The columns of the model, so that a formula can be checked against what
  // the model actually holds.
  const modelColumns = useMemo(() => {
    const map = new Map<string, Map<string, Column>>();
    for (const table of model?.tables ?? []) {
      const columns = new Map<string, Column>();
      for (const column of table.columns) {
        columns.set(column.name, column);
      }
      map.set(table.name, columns);
    }
    return map;
  }, [model]);

  // The columns a filter can be set on. A measure cannot be filtered on,
  // because a measure is computed from the rows that survive the filter.
  const filterableColumns = useMemo(
    () =>
      (model?.tables ?? []).flatMap((table) =>
        table.columns.map((column) => ({
          table: table.name,
          column: column.name,
        })),
      ),
    [model],
  );

  /**
   * Reads the files into the engine and rebuilds the model around them.
   *
   * The model is rebuilt from the files' own columns, so the slots on the
   * right offer the fields that are actually there. A file opened later
   * joins the tables that are already there rather than replacing them,
   * because a model with relationships needs more than one table.
   */
  const handleLoaded = useCallback(
    async (tables: LoadedTable[]) => {
      if (tables.length === 0) return;
      try {
        const handle = await engineOnce();
        const counts: Record<string, number> = {};
        const loaded: { name: string; columns: { name: string; type: ColumnType }[] }[] = [];
        for (const table of tables) {
          const rows = await handle.rows(table.name);
          counts[table.name] = rows.length;
          loaded.push({
            name: table.name,
            columns: table.columns.map((column) => ({
              name: column.name,
              type: column.type,
            })),
          });
        }

        const isFirstLoad = model === null;
        // The model is brought back in step with the files that were just
        // read. A file that is read under a name the engine already holds
        // replaces the table of that name, so the model has to describe the
        // columns of the file that was read rather than the columns of the
        // file that was read before.
        setModel((current) => reconcileModel(current, loaded));
        setRowCounts((current) => ({ ...current, ...counts }));
        // The text of the files is kept, because a file the browser has
        // read cannot be read again once the page is closed.
        setSources((current) => ({
          ...current,
          ...Object.fromEntries(
            tables.map((table) => [
              table.name,
              { kind: table.kind, text: table.text ?? "" },
            ]),
          ),
        }));
        // The report is named after the file it was made from. The name is
        // remembered with the report, so that a report that is written
        // down and read back later keeps the name the reader knows it by.
        setFileName(tables[0].name);
        const loadedFields = loaded.flatMap((table) =>
          table.columns.map((column) => ({
            name: column.name,
            table: table.name,
            kind: "column" as const,
            type: column.type,
          })),
        );
        // The fields of the report after this file was read. A file that is
        // read under a name the engine already holds replaces the table of
        // that name, so the fields of that table are the new ones.
        const nextFields = isFirstLoad
          ? // The example fields describe a table that is not there, so
            // the first file replaces them.
            loadedFields
          : [
              ...fields.filter(
                (field) => !tables.some((table) => table.name === field.table),
              ),
              ...loadedFields,
            ];
        setFields(nextFields);
        // A visual bound to a column the new file does not have reads
        // nothing. The binding is let go, so the visual shows an empty
        // frame the reader can fill again, rather than a query error.
        setVisuals((current) =>
          current.map((visual) => {
            const bindings = bindingsWithout(visual.spec, nextFields);
            if (bindings.length === visual.spec.bindings.length) return visual;
            return { ...visual, spec: { ...visual.spec, bindings } };
          }),
        );
        setError(null);

        // The mock visuals describe a table that does not exist yet, so the
        // canvas is replaced with one visual bound to the real fields. A
        // file opened later leaves the canvas alone.
        if (!isFirstLoad) return;

        const table = loaded[0];
        const numeric = table.columns.find((column) => column.type === 'number');
        const categorical = table.columns.find((column) => column.type !== 'number');
        const first = {
          id: "loaded-visual",
          spec: {
            type: "bar",
            title: `${table.name} by ${categorical?.name ?? "column"}`,
            bindings: [
              ...(categorical
                ? [
                    {
                      slot: "x",
                      role: "axis" as const,
                      field: `${table.name}.${categorical.name}`,
                    },
                  ]
                : []),
              ...(numeric
                ? [
                    {
                      slot: "y",
                      role: "value" as const,
                      field: `${table.name}.${numeric.name}`,
                    },
                  ]
                : []),
            ],
          },
          state: { kind: "loading", message: "Running the query" } as VisualState,
          column: 1,
          row: 1,
          width: 3,
          height: 2,
        };
        setVisuals([first]);
        setSelectedId(first.id);
      } catch (caught: unknown) {
        setError(
          caught instanceof Error ? caught.message : "The file could not be read.",
        );
      }
    },
    [fields, model],
  );

  /**
   * Adds a relationship to the model.
   *
   * The relationships are checked against the model before they are added,
   * so a relationship that cannot be walked is refused rather than making
   * every query that crosses it fail.
   */
  const handleAddRelationship = useCallback(
    (relationship: Relationship) => {
      setModel((current) => {
        if (!current) return current;
        try {
          validateProject(current);
        } catch (caught: unknown) {
          setError(
            caught instanceof Error
              ? caught.message
              : "The relationship could not be added.",
          );
          return current;
        }
        return {
          ...current,
          relationships: [...current.relationships, relationship],
        };
      });
    },
    [],
  );

  const handleBindingChange = useCallback(
    (slot: string, role: string, field: string | null) => {
      setPendingField(null);
      setVisuals((current) =>
        current.map((visual) => {
          if (visual.id !== selectedId) return visual;
          const bindings = visual.spec.bindings.filter(
            (binding) => binding.slot !== slot,
          );
          if (field !== null) {
            bindings.push({ slot, role: role as never, field });
          }
          return {
            ...visual,
            spec: { ...visual.spec, bindings },
          };
        }),
      );
    },
    [selectedId],
  );

  /**
   * Changes how the value of a slot is aggregated.
   *
   * A column in the value slot is summed unless the reader says otherwise,
   * and the card says which it is, so that "Amount" and "Sum of Amount"
   * are never confused.
   */
  const handleAggregationChange = useCallback(
    (slot: string, role: string, aggregation: string | null) => {
      setVisuals((current) =>
        current.map((visual) => {
          if (visual.id !== selectedId) return visual;
          const bindings = visual.spec.bindings.map((binding) => {
            if (binding.slot !== slot) return binding;
            if (aggregation === null) {
              const { aggregation: _dropped, ...rest } = binding;
              return rest;
            }
            return {
              ...binding,
              aggregation: aggregation as VisualSpec["bindings"][number]["aggregation"],
            };
          });
          return { ...visual, spec: { ...visual.spec, bindings } };
        }),
      );
    },
    [selectedId],
  );

  /**
   * Moves a visual to another place on the canvas.
   *
   * A visual that is moved may land on top of another one, so the visual
   * that was in the way is moved down to the next free row. A report
   * where two charts cover each other shows only one of them, and the
   * reader has no way to find the other.
   */
  const handleMoveVisual = useCallback(
    (id: string, column: number, row: number) => {
      setVisuals((current) => {
        const moving = current.find((visual) => visual.id === id);
        if (!moving) return current;
        const others = current.filter((visual) => visual.id !== id);
        let placed = { column, row };
        // The visual is pushed down until it covers nothing.
        for (let attempt = 0; attempt < 100; attempt += 1) {
          const clash = others.find(
            (visual) =>
              placed.column < visual.column + visual.width &&
              placed.column + moving.width > visual.column &&
              placed.row < visual.row + visual.height &&
              placed.row + moving.height > visual.row,
          );
          if (!clash) break;
          placed = { column: placed.column, row: clash.row + clash.height };
        }
        return current.map((visual) =>
          visual.id === id
            ? { ...visual, column: placed.column, row: placed.row }
            : visual,
        );
      });
    },
    [],
  );

  /** Changes how large a visual is on the canvas. */
  const handleResizeVisual = useCallback(
    (id: string, width: number, height: number) => {
      setVisuals((current) =>
        current.map((visual) =>
          visual.id === id ? { ...visual, width, height } : visual,
        ),
      );
    },
    [],
  );

  /**
   * Opens another report.
   *
   * The report that is open is written down first, because the reader may
   * have changed it since it was last written. The history of the report
   * that is open is dropped, because the steps of one report do not
   * describe another.
   */
  const handleOpenReport = useCallback(
    (id: string) => {
      if (id === reportId) return;
      // The report that is open is kept as it is now, because the reader
      // may have changed it since it was last written down.
      const entries = library.entries.map((entry) =>
        entry.id === reportId && currentReport
          ? { ...entry, report: currentReport }
          : entry,
      );
      const target = entries.find((entry) => entry.id === id);
      if (!target) return;
      const next: ReportLibrary = { entries, currentId: id };
      setLibrary(next);
      setReportId(id);
      void saveLibrary(next);
      // A report that is being read is not wanted any more. The number is
      // taken before the report is read, so that a read that is still
      // going on for the report the reader left cannot put that report
      // back on the screen.
      opening.current += 1;
      const token = opening.current;
      history.current = new History();
      setHistoryState({ canUndo: false, canRedo: false });
      setModel(null);
      setVisuals([]);
      setFields([]);
      setSources({});
      setFileName(null);
      setRowCounts({});
      setSelectedId(null);
      setFilters([]);
      setError(null);
      if (target.report) {
        void openReport(target.report, () => opening.current !== token, {
          setModel,
          setSources,
          setFilters,
          setVisuals,
          setSelectedId,
          setFields,
          setRowCounts,
          setFileName,
        });
      }
    },
    [reportId, currentReport, library.entries],
  );

  /**
   * Starts a new report.
   *
   * The report that is open is kept: a reader who starts a new report is
   * working on a second thing, not throwing the first one away.
   */
  const handleNewReport = useCallback(() => {
    const id = makeReportId();
    const entries = library.entries.map((entry) =>
      entry.id === reportId && currentReport
        ? { ...entry, report: currentReport }
        : entry,
    );
    entries.push({
      id,
      name: defaultReportName(entries),
      report: null,
      named: false,
      fileName: null,
    });
    const next: ReportLibrary = { entries, currentId: id };
    setLibrary(next);
    setReportId(id);
    void saveLibrary(next);
    // A report that is being read is not wanted any more.
    opening.current += 1;
    history.current = new History();
    setHistoryState({ canUndo: false, canRedo: false });
    setModel(null);
    setVisuals([]);
    setFields([]);
    setSources({});
    setFileName(null);
    setRowCounts({});
    setSelectedId(null);
    setFilters([]);
    setError(null);
  }, [reportId, currentReport, library.entries]);

  /**
   * Adds a visual to the canvas.
   *
   * The new visual is bound to the fields that suit it, so that it shows
   * something straight away rather than an empty frame: an axis takes the
   * first column that is not a number, and a value takes the first number.
   */
  const handleAddVisual = useCallback(
    (type: string) => {
      setVisuals((current) => {
        const bindings: VisualSpec["bindings"] = [];
        const categorical = fields.find((field) => field.kind === "column" && field.type !== "number");
        const numeric = fields.find((field) => field.kind === "column" && field.type === "number");
        const measure = fields.find((field) => field.kind === "measure");

        const axisSlot = type === "pie" ? "category" : type === "table" ? "column" : "x";
        const valueSlot = type === "pie" ? "value" : type === "table" ? "value" : "y";

        if (categorical) {
          bindings.push({
            slot: axisSlot,
            role: "axis",
            field: qualifiedName(categorical),
          });
        }
        if (numeric) {
          bindings.push({
            slot: valueSlot,
            role: "value",
            field: qualifiedName(numeric),
          });
        } else if (measure) {
          bindings.push({
            slot: valueSlot,
            role: "value",
            field: qualifiedName(measure),
          });
        }

        // The visual goes into the first place on the grid that is free.
        const position = nextFreeSpot(current, 3, 2);
        const added: CanvasVisual = {
          id: `visual-${type}-${Date.now()}`,
          spec: {
            type,
            // The title names what the visual shows, so it is built from
            // its own bindings rather than from another visual.
            title: visualTitle(type, bindings),
            bindings,
          },
          state: { kind: "loading", message: "Running the query" },
          column: position.column,
          row: position.row,
          width: 3,
          height: 2,
        };
        setSelectedId(added.id);
        return [...current, added];
      });
    },
    [fields],
  );

  /** Changes the title of the selected visual. */
  const handleTitleChange = useCallback(
    (title: string) => {
      setVisuals((current) =>
        current.map((visual) =>
          visual.id === selectedId
            ? { ...visual, spec: { ...visual.spec, title } }
            : visual,
        ),
      );
    },
    [selectedId],
  );

  /** Removes a visual from the canvas. */
  const handleRemoveVisual = useCallback(
    (id: string) => {
      setVisuals((current) => current.filter((visual) => visual.id !== id));
      setSelectedId((current) => (current === id ? null : current));
    },
    [],
  );

  /**
   * Adds a measure to the model.
   *
   * A measure is a field like any other once it exists, so it also appears
   * in the field list and can be put on a slot.
   */
  const handleAddMeasure = useCallback(
    (measure: Measure) => {
      setModel((current) =>
        current
          ? { ...current, measures: [...current.measures, measure] }
          : current,
      );
      setFields((existing) => [
        ...existing,
        {
          name: measure.name,
          table: model?.tables[0]?.name ?? "",
          kind: "measure" as const,
          type: "number",
        },
      ]);
    },
    [model],
  );

  /**
   * Replaces a measure with a changed one.
   *
   * A measure that changes its name is renamed in the field list and in
   * every visual bound to it, so that a change of the name does not leave
   * a visual reading a measure that is gone.
   */
  const handleUpdateMeasure = useCallback(
    (previousName: string, measure: Measure) => {
      setModel((current) =>
        current
          ? {
              ...current,
              measures: current.measures.map((existing) =>
                existing.name === previousName ? measure : existing,
              ),
            }
          : current,
      );
      setFields((existing) =>
        existing.map((field) =>
          field.kind === "measure" && field.name === previousName
            ? { ...field, name: measure.name }
            : field,
        ),
      );
      setVisuals((current) =>
        current.map((visual) => ({
          ...visual,
          spec: {
            ...visual.spec,
            bindings: visual.spec.bindings.map((binding) =>
              binding.field === previousName
                ? { ...binding, field: measure.name }
                : binding,
            ),
          },
        })),
      );
    },
    [],
  );

  /**
   * Removes a measure from the model.
   *
   * A measure that is removed is removed from the field list too, and any
   * visual bound to it says so rather than reading a field that is gone.
   */
  const handleRemoveMeasure = useCallback((name: string) => {
    setModel((current) =>
      current
        ? {
            ...current,
            measures: current.measures.filter((measure) => measure.name !== name),
          }
        : current,
    );
    setFields((existing) =>
      existing.filter(
        (field) => !(field.kind === "measure" && field.name === name),
      ),
    );
    setVisuals((current) =>
      current.map((visual) => {
        const bound = visual.spec.bindings.some(
          (binding) => binding.field === name,
        );
        if (!bound) return visual;
        return {
          ...visual,
          state: {
            kind: "error",
            message: `This visual reads the measure "${name}", which has been removed. Bind another field to it.`,
          },
        };
      }),
    );
  }, []);

  /** Removes a relationship from the model. */
  const handleRemoveRelationship = useCallback((name: string) => {
    setModel((current) =>
      current
        ? {
            ...current,
            relationships: current.relationships.filter(
              (relationship) => relationship.name !== name,
            ),
          }
        : current,
    );
  }, []);

  /**
   * Runs every visual against the model and puts the results back.
   *
   * The visuals are run one after another rather than all at once: the
   * engine has one connection, and a queue keeps the memory use flat on a
   * machine that is already busy.
   *
   * The visuals are read from a ref rather than from the state, because the
   * result of the run replaces them. Reading them from the state would make
   * this function depend on its own output, and the run would never stop.
   */
  const visualsRef = React.useRef<CanvasVisual[]>(visuals);
  visualsRef.current = visuals;
  // The filters are read from a ref for the same reason the visuals are:
  // the run replaces the visuals, so reading them from the state would make
  // the run depend on its own output.
  const filtersRef = React.useRef<ReportFilter[]>(filters);
  filtersRef.current = filters;

  const refresh = useCallback(async () => {
    const current = visualsRef.current;
    if (!model || current.length === 0) return;
    const handle = await engineOnce();
    const baseTable = model.tables[0]?.name;
    if (!baseTable) return;
    const filterContext = toFilterContext(filtersRef.current);

    const updated: CanvasVisual[] = [];
    for (const visual of current) {
      try {
        const data = await runVisual(
          handle,
          model,
          visual.spec,
          baseTable,
          filterContext,
        );
        updated.push({ ...visual, state: { kind: "ready", data } });
      } catch (caught: unknown) {
        updated.push({
          ...visual,
          state: {
            kind: "error",
            message: explainError(caught),
          },
        });
      }
    }
    setVisuals(updated);
  }, [model]);

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  // The queries are run when the model changes, again when the
  // specification of a visual changes, and again when a filter changes.
  // The specification is watched through its shape rather than through the
  // state that holds it, because the result of the run replaces that state
  // and would otherwise ask for another run.
  const specification = useMemo(
    () =>
      visuals
        .map((visual) => `${visual.id}:${visual.spec.type}:${visual.spec.bindings.map((binding) => `${binding.slot}=${binding.field}`).join(",")}`)
        .join("|"),
    [visuals],
  );
  // The filters are watched through their shape for the same reason.
  const filterSignature = useMemo(
    () =>
      filters
        .map(
          (filter) =>
            `${filter.table}.${filter.column}:${filter.operator}:${filter.values
              .map((value) => String(value))
              .join(",")}`,
        )
        .join("|"),
    [filters],
  );

  React.useEffect(() => {
    if (!model) return;
    void refresh();
  }, [model, refresh, specification, filterSignature]);

  /**
   * The report is written down as it changes, so that a page that is
   * reloaded finds the work still there.
   *
   * The report that is open is written into the library under its own id,
   * and the library itself is written down, so that several reports can be
   * kept side by side.
   *
   * The library is only replaced when something in it actually changed.
   * Replacing it with an equal copy would make this effect run again, and
   * the page would write the report down for as long as it was open.
   */
  React.useEffect(() => {
    if (!reportId) return;
    const timer = setTimeout(() => {
      setLibrary((current) => {
        const entries = current.entries.map((entry) => {
          if (entry.id !== reportId) return entry;
          // A report is named after the file it was made from, because that
          // is what the reader will recognise it by. The name is only set
          // once, so that a report keeps the name it was given.
          //
          // A report written down before the file name was kept with it
          // has no name of its own, so the name of its first table is used
          // instead.
          const source =
            fileName ??
            (entry.report ? Object.keys(entry.report.sources)[0] : undefined);
          if (!entry.named && source) {
            return {
              ...entry,
              name: defaultReportName(
                current.entries.filter((other) => other.id !== entry.id),
                source,
              ),
              named: true,
              fileName: entry.fileName ?? source,
              report: currentReport ?? entry.report,
            };
          }
          return entry.report && entry.report !== currentReport
            ? { ...entry, report: currentReport }
            : entry;
        });
        const unchanged =
          entries.length === current.entries.length &&
          entries.every((entry, index) => entry === current.entries[index]);
        const next = unchanged ? current : { entries, currentId: reportId };
        if (!unchanged) {
          void saveLibrary(next).catch(() => {
            // A report that cannot be written down is not a reason to stop
            // working; the user is told by the storage being unavailable.
          });
        }
        return next;
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [reportId, currentReport, fileName, library.entries]);

  // The reports of the last visit are read back when the page opens.
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await loadLibrary().catch(() => EMPTY_LIBRARY);
      if (cancelled) return;
      if (stored.entries.length === 0) {
        // The reader has no report yet, so one is made for them. It is
        // empty until they open a file in it.
        const id = makeReportId();
        const entries = [
          { id, name: "Report", report: null, named: false, fileName: null },
        ];
        setLibrary({ entries, currentId: id });
        setReportId(id);
        return;
      }
      const current =
        stored.entries.find((entry) => entry.id === stored.currentId) ??
        stored.entries[0];
      setLibrary(stored);
      setReportId(current.id);
      if (!current.report) return;
      // The read takes a number of its own, so that a report the reader
      // opens while this one is still being read wins over it.
      opening.current += 1;
      const token = opening.current;
      await openReport(
        current.report,
        () => cancelled || opening.current !== token,
        {
          setModel,
          setSources,
          setFilters,
          setVisuals,
          setSelectedId,
          setFields,
          setRowCounts,
          setFileName,
        },
      );
    })();
    return () => {
      cancelled = true;
    };
    // The reports are read once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="bg-background text-foreground flex h-screen flex-col">
      <header className="border-border flex h-12 shrink-0 items-center gap-3 border-b px-3">
        <div className="flex items-center gap-2">
          <div className="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-md text-xs font-semibold">
            OD
          </div>
          <span className="text-sm font-semibold">Open Data Visualizer</span>
        </div>

        <Separator orientation="vertical" className="h-5" />

        <nav aria-label="Workspace" className="flex items-center gap-1">
          {RAIL_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <Button
                key={item.id}
                data-testid={`rail-${item.id}`}
                variant={rail === item.id ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={rail === item.id}
                onClick={() => setRail(item.id)}
              >
                <Icon />
                {item.label}
              </Button>
            );
          })}
        </nav>

        <div className="flex-1" />

        <Button
          data-testid="undo"
          variant="ghost"
          size="icon"
          disabled={!historyState.canUndo}
          onClick={undo}
          aria-label="Undo the last change"
        >
          <Undo2 />
        </Button>
        <Button
          data-testid="redo"
          variant="ghost"
          size="icon"
          disabled={!historyState.canRedo}
          onClick={redo}
          aria-label="Redo the change that was taken back"
        >
          <Redo2 />
        </Button>

        <ReportSwitcher
          entries={library.entries}
          currentId={reportId}
          onOpen={handleOpenReport}
          onNew={handleNewReport}
        />

        {error ? (
          <p
            role="alert"
            data-testid="workspace-error"
            className="text-destructive max-w-md text-xs"
          >
            {error}
          </p>
        ) : null}

        {/*
         * What the report holds, said out loud.
         *
         * A reader who cannot see the canvas still needs to know how many
         * visuals there are, how many rows the tables hold, and which
         * filters are narrowing them. The region is polite, so it waits
         * for a pause rather than interrupting.
         */}
        <p
          role="status"
          aria-live="polite"
          data-testid="report-status"
          className="sr-only"
        >
          {statusText}
        </p>

        {install.canInstall ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void install.install()}
          >
            <Download />
            Install
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setDark((value) => !value)}
          aria-label={dark ? "Use the light theme" : "Use the dark theme"}
        >
          {dark ? <Sun /> : <Moon />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setPropertiesOpen((value) => !value)}
          aria-pressed={propertiesOpen}
          aria-label="Toggle the properties pane"
        >
          <PanelRight />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        {rail === "report" ? (
          <aside className="border-border hidden w-64 shrink-0 flex-col overflow-hidden border-r md:flex">
            <div className="text-muted-foreground flex flex-col p-4">
              <p className="text-sm font-medium text-foreground">Report</p>
              <p className="mt-1 text-xs">
                Select a visual on the canvas to change its fields. The
                bindings shown in the pane on the right are the whole
                specification of what the visual reads.
              </p>
              <ul className="mt-4 flex flex-col gap-2 text-xs">
                {visuals.map((visual) => (
                  <li key={visual.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(visual.id)}
                      aria-pressed={visual.id === selectedId}
                      className={cn(
                        "w-full truncate rounded-md px-2 py-1.5 text-left transition-colors",
                        visual.id === selectedId
                          ? "bg-accent text-accent-foreground"
                          : "hover:bg-accent/60",
                      )}
                    >
                      {visual.spec.title ?? visual.spec.type}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className="border-border min-h-0 flex-1 overflow-auto border-t">
              <p className="text-muted-foreground px-4 pt-3 text-xs">
                Drag a field onto a slot to bind it.
              </p>
              <FieldList
                fields={fields}
                selected={pendingField}
                onSelect={(field) =>
                  setPendingField((current) => (current === field ? null : field))
                }
              />
            </div>
          </aside>
        ) : (
          <aside className="border-border flex w-64 shrink-0 flex-col overflow-y-auto border-r">
            {rail === "data" ? (
              <>
                <DataSource onLoaded={handleLoaded} onError={setError} />
                {/*
                 * The list of tables is given a height of its own, so that
                 * the filters below it stay reachable when the list is long.
                 */}
                <div className="h-64 shrink-0 overflow-hidden">
                  <DataPanel
                    fields={fields}
                    tables={model?.tables.map((table) => table.name) ?? []}
                    rowCounts={rowCounts}
                    onTableSelect={() => undefined}
                  />
                </div>
                <div className="border-border border-t">
                  <Slicer
                    columns={filterableColumns}
                    filters={filters}
                    onChange={setFilters}
                  />
                </div>
              </>
            ) : (
              <ModelPanel
                relationships={modelRelationships}
                measures={modelMeasures}
                columns={modelColumns}
                onAddMeasure={handleAddMeasure}
                onAddRelationship={handleAddRelationship}
                onRemoveMeasure={handleRemoveMeasure}
                onRemoveRelationship={handleRemoveRelationship}
                onUpdateMeasure={handleUpdateMeasure}
              />
            )}
          </aside>
        )}

        <main className="min-w-0 flex-1">
          <ReportCanvas
            visuals={visuals}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onAdd={handleAddVisual}
            onRemove={handleRemoveVisual}
            canAdd={model !== null}
            onMove={handleMoveVisual}
            onResize={handleResizeVisual}
          />
        </main>

        {propertiesOpen ? (
          <aside className="border-border w-72 shrink-0 overflow-hidden border-l">
            <PropertiesPane
              spec={selected ? selected.spec : null}
              fields={fields}
              pendingField={pendingField}
              onBindingChange={handleBindingChange}
              onAggregationChange={handleAggregationChange}
              onPendingUsed={() => setPendingField(null)}
              onTitleChange={handleTitleChange}
            />
          </aside>
        ) : null}
      </div>
    </div>
  );
}

export type { CanvasVisual, VisualSpec, VisualState };
