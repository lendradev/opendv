"use client";

// The report canvas.
//
// The canvas is a grid. It knows where each visual sits, and nothing about
// what the visual shows. Selecting a visual is a local state change; it
// does not re-render the canvas, because the canvas does not depend on the
// selection.

import * as React from "react";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  LineChart,
  PieChart,
  Table2,
  GripVertical,
  Maximize2,
  Trash2,
} from "lucide-react";

import { Chart } from "@/components/visual/chart";
import { CanvasToolbar } from "@/components/report/canvas-toolbar";
import { cn } from "@/lib/utils";
import type { VisualData, VisualSpec, VisualState } from "@/lib/visual/spec";

export interface CanvasVisual {
  id: string;
  spec: VisualSpec;
  state: VisualState;
  /** Grid position: column and row on the canvas grid. */
  column: number;
  row: number;
  /** Grid size, in columns and rows. */
  width: number;
  height: number;
}

const VISUAL_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  bar: BarChart3,
  line: LineChart,
  pie: PieChart,
  table: Table2,
};

export interface ReportCanvasProps {
  visuals: CanvasVisual[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Called with the kind of visual to add. */
  onAdd: (type: string) => void;
  /** Called with the id of the visual to remove. */
  onRemove: (id: string) => void;
  /** Whether there is data to draw a visual from. */
  canAdd: boolean;
  /** Called with the id of the visual and where it now sits. */
  onMove?: (
    id: string,
    column: number,
    row: number,
  ) => void;
  /** Called with the id of the visual and how large it now is. */
  onResize?: (id: string, width: number, height: number) => void;
}

/** The number of columns on the canvas grid. */
const GRID_COLUMNS = 6;
/** The smallest a visual may be, in grid cells. */
const MINIMUM_WIDTH = 2;
const MINIMUM_HEIGHT = 2;
/** The height of one row of the grid, in pixels. It matches grid-auto-rows. */
const CELL_HEIGHT = 160;

export function ReportCanvas({
  visuals,
  selectedId,
  onSelect,
  onAdd,
  onRemove,
  canAdd,
  onMove,
  onResize,
}: ReportCanvasProps) {
  const ordered = useMemo(
    () => [...visuals].sort((a, b) => a.row - b.row || a.column - b.column),
    [visuals],
  );
  // The observer that keeps the cell width in step with the grid.
  const observer = useRef<ResizeObserver | null>(null);
  // The width of one cell of the grid, measured from the grid itself. A
  // drag is turned into a number of cells by dividing the distance the
  // pointer travelled by this.
  const [cellWidth, setCellWidth] = useState(0);

  /**
   * Measures the grid when it appears.
   *
   * The grid is only rendered once there is a visual to put on it, so it is
   * measured through a callback ref rather than through an effect: an
   * effect on mount would find no grid to measure and never measure one.
   */
  const measureGrid = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!element) return;
    const measure = () => {
      const bounds = element.getBoundingClientRect();
      const styles = getComputedStyle(element);
      const gap = parseFloat(styles.gap || "0") || 0;
      setCellWidth((bounds.width - gap * (GRID_COLUMNS - 1)) / GRID_COLUMNS);
    };
    measure();
    const next = new ResizeObserver(measure);
    next.observe(element);
    observer.current = next;
  }, []);

  React.useEffect(() => () => observer.current?.disconnect(), []);

  return (
    <div className="flex h-full flex-col">
      <CanvasToolbar
        onAdd={onAdd}
        onRemove={() => selectedId && onRemove(selectedId)}
        canRemove={selectedId !== null}
        canAdd={canAdd}
      />
      <div
        data-testid="report-canvas"
        className="bg-muted/40 h-full overflow-auto p-4"
        onClick={() => onSelect(null)}
      >
        {ordered.length === 0 ? (
          <div
            data-testid="canvas-empty"
            className="text-muted-foreground flex h-full min-h-40 flex-col items-center justify-center gap-2 text-center"
          >
            <p className="text-sm">No visuals yet.</p>
            <p className="text-xs">
              Open a file in the Data panel, then add a visual from the
              toolbar above.
            </p>
          </div>
        ) : (
          <div ref={measureGrid} className="grid grid-cols-6 grid-auto-rows-40 gap-4">
            {ordered.map((visual) => (
              <VisualCard
                key={visual.id}
                visual={visual}
                selected={visual.id === selectedId}
                onSelect={onSelect}
                onRemove={onRemove}
                onMove={onMove}
                onResize={onResize}
                cellWidth={cellWidth}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface VisualCardProps {
  visual: CanvasVisual;
  selected: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onMove?: (id: string, column: number, row: number) => void;
  onResize?: (id: string, width: number, height: number) => void;
  /** The width of one cell of the grid, in pixels. */
  cellWidth: number;
}

/**
 * One visual on the canvas.
 *
 * The card is memoised, because selecting a visual redraws the canvas and
 * every card on it would otherwise be drawn again. A card that is not
 * selected has not changed, so it does not need to be.
 */
const VisualCard = memo(function VisualCard({
  visual,
  selected,
  onSelect,
  onRemove,
  onMove,
  onResize,
  cellWidth,
}: VisualCardProps) {
  const Icon = VISUAL_ICONS[visual.spec.type] ?? BarChart3;
  // The drag is tracked through a ref rather than through state, because
  // the pointer moves many times a second and the card does not redraw for
  // each of them.
  const drag = useRef<{
    kind: "move" | "resize";
    startX: number;
    startY: number;
    column: number;
    row: number;
    width: number;
    height: number;
    /**
     * Where the visual would sit if the pointer were let go now.
     *
     * The ref holds it as well as the state, because the pointer may be
     * let go before the state has caught up with it.
     */
    placed: { column: number; row: number; width: number; height: number };
  } | null>(null);
  /**
   * Where the visual would sit if the pointer were let go now.
   *
   * The preview is held by the card rather than by the report, so that the
   * pointer moving does not ask the whole report to redraw. The report is
   * told once, when the pointer is let go: a drag is one change, and one
   * change is one step in the history.
   */
  const [preview, setPreview] = useState<{
    column: number;
    row: number;
    width: number;
    height: number;
  } | null>(null);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onSelect(visual.id);
        return;
      }
      // The arrow keys move the visual, so that a report can be arranged
      // with the keyboard alone.
      if (!onMove || !selected) return;
      const step: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const move = step[event.key];
      if (!move) return;
      event.preventDefault();
      const column = Math.min(
        Math.max(1, visual.column + move[0]),
        GRID_COLUMNS - visual.width + 1,
      );
      const row = Math.max(1, visual.row + move[1]);
      onMove(visual.id, column, row);
    },
    [onMove, onSelect, selected, visual.id, visual.column, visual.row, visual.width],
  );

  /**
   * Makes the visual bigger or smaller with the keyboard.
   *
   * The handle that resizes is a handle of its own, so the arrow keys
   * that reach it have to resize. The card's own handler moves the
   * visual, and it would answer first, because the handle is inside the
   * card - so the handle stops the event from carrying on.
   */
  const handleResizeKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (!onResize || !selected) return;
      const step: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const change = step[event.key];
      if (!change) return;
      event.preventDefault();
      event.stopPropagation();
      const width = Math.min(
        Math.max(MINIMUM_WIDTH, visual.width + change[0]),
        GRID_COLUMNS - visual.column + 1,
      );
      const height = Math.max(MINIMUM_HEIGHT, visual.height + change[1]);
      if (width === visual.width && height === visual.height) return;
      onResize(visual.id, width, height);
    },
    [onResize, selected, visual.id, visual.column, visual.row, visual.width, visual.height],
  );

  const startPointer = useCallback(
    (kind: "move" | "resize") => (event: React.PointerEvent) => {
      event.stopPropagation();
      event.preventDefault();
      drag.current = {
        kind,
        startX: event.clientX,
        startY: event.clientY,
        column: visual.column,
        row: visual.row,
        width: visual.width,
        height: visual.height,
        placed: {
          column: visual.column,
          row: visual.row,
          width: visual.width,
          height: visual.height,
        },
      };
      (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
      onSelect(visual.id);
    },
    [onSelect, visual.column, visual.row, visual.width, visual.height, visual.id],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent) => {
      const current = drag.current;
      if (!current) return;
      if (cellWidth <= 0) return;
      const columns = Math.round((event.clientX - current.startX) / cellWidth);
      const rows = Math.round((event.clientY - current.startY) / CELL_HEIGHT);
      if (current.kind === "move") {
        const column = Math.min(
          Math.max(1, current.column + columns),
          GRID_COLUMNS - current.width + 1,
        );
        const row = Math.max(1, current.row + rows);
        current.placed = {
          column,
          row,
          width: current.width,
          height: current.height,
        };
        setPreview((existing) =>
          existing &&
          existing.column === column &&
          existing.row === row
            ? existing
            : { ...current.placed },
        );
        return;
      }
      const width = Math.min(
        Math.max(MINIMUM_WIDTH, current.width + columns),
        GRID_COLUMNS - current.column + 1,
      );
      const height = Math.max(MINIMUM_HEIGHT, current.height + rows);
      current.placed = {
        column: current.column,
        row: current.row,
        width,
        height,
      };
      setPreview((existing) =>
        existing &&
        existing.width === width &&
        existing.height === height
          ? existing
          : { ...current.placed },
      );
    },
    [cellWidth],
  );

  /**
   * Ends the drag and tells the report where the visual ended up.
   *
   * The report is told once, so that a drag is one step in the history
   * rather than one step per pixel the pointer travelled.
   */
  const endPointer = useCallback(() => {
    const current = drag.current;
    drag.current = null;
    setPreview(null);
    if (!current) return;
    const placed = current.placed;
    if (current.kind === "move") {
      if (placed.column !== current.column || placed.row !== current.row) {
        onMove?.(visual.id, placed.column, placed.row);
      }
      return;
    }
    if (placed.width !== current.width || placed.height !== current.height) {
      onResize?.(visual.id, placed.width, placed.height);
    }
  }, [onMove, onResize, visual.id]);

  /**
   * Abandons the drag.
   *
   * A drag that is cancelled leaves the visual where it was: the pointer
   * was taken away, so the reader did not ask for a change.
   */
  const cancelPointer = useCallback(() => {
    drag.current = null;
    setPreview(null);
  }, []);

  return (
    <div
      data-testid="visual-card"
      data-visual-id={visual.id}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(visual.id);
      }}
      onKeyDown={handleKeyDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointer}
      onPointerCancel={cancelPointer}
      style={{
        gridColumn: `${preview?.column ?? visual.column} / span ${preview?.width ?? visual.width}`,
        gridRow: `${preview?.row ?? visual.row} / span ${preview?.height ?? visual.height}`,
      }}
      className={cn(
        "bg-card focus-visible:ring-ring relative flex min-h-40 flex-col rounded-lg border transition-shadow focus-visible:ring-2 focus-visible:outline-none",
        selected
          ? "border-ring ring-ring/20 ring-2"
          : "border-border hover:border-muted-foreground/40",
      )}
    >
      <div className="flex items-start gap-2 px-4 pt-3 pb-1">
        <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">
            {visual.spec.title ?? visual.spec.type}
          </p>
          <p className="text-muted-foreground truncate text-xs">
            {describeBindings(visual.spec)}
          </p>
        </div>
        {/*
         * The grip is the handle the visual is moved by. It is a button, so
         * that the keyboard can reach it, and it is what the pointer
         * presses to start a move.
         */}
        <button
          type="button"
          data-testid={`move-${visual.id}`}
          aria-label={`Move ${visual.spec.title ?? visual.spec.type}`}
          onPointerDown={startPointer("move")}
          className="text-muted-foreground/50 hover:text-muted-foreground focus-visible:ring-ring -mt-0.5 shrink-0 cursor-grab rounded p-0.5 focus-visible:ring-2 focus-visible:outline-none active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </button>
        {selected ? (
          <button
            type="button"
            data-testid={`remove-${visual.id}`}
            aria-label={`Remove ${visual.spec.title ?? visual.spec.type}`}
            onClick={(event) => {
              event.stopPropagation();
              onRemove(visual.id);
            }}
            className="text-muted-foreground hover:text-destructive shrink-0 rounded p-0.5"
          >
            <Trash2 className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 px-2 pb-3">
        <VisualBody visual={visual} />
      </div>
      {selected ? (
        <button
          type="button"
          data-testid={`resize-${visual.id}`}
          aria-label={`Resize ${visual.spec.title ?? visual.spec.type}`}
          onPointerDown={startPointer("resize")}
          onKeyDown={handleResizeKeyDown}
          className="text-muted-foreground/60 hover:text-foreground focus-visible:ring-ring absolute right-1 bottom-1 cursor-se-resize rounded p-0.5 focus-visible:ring-2 focus-visible:outline-none"
        >
          <Maximize2 className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
});

function VisualBody({ visual }: { visual: CanvasVisual }) {
  if (visual.state.kind !== "ready") {
    return (
      <div
        data-testid="visual-state"
        className="text-muted-foreground flex h-full min-h-24 items-center justify-center text-center text-xs"
      >
        {visual.state.message}
      </div>
    );
  }

  if (visual.spec.type === "table") {
    return <DataTable data={visual.state.data} spec={visual.spec} />;
  }

  return (
    <Chart
      type={visual.spec.type}
      data={visual.state.data}
      chartId={visual.id}
    />
  );
}

function DataTable({ data, spec }: { data: VisualData; spec: VisualSpec }) {
  // The first column of a table holds the field the reader bound to it,
  // so the header says which field that is rather than a word that is the
  // same for every table.
  const grouped = spec.bindings.find((binding) => binding.role === "axis" || binding.role === "detail");
  return (
    <div data-testid="data-table" className="h-full overflow-auto">
      <table className="w-full text-xs">
        <thead className="bg-muted/50 sticky top-0">
          <tr>
            <th className="px-2 py-1 text-left font-medium">
              {grouped ? shortName(grouped.field) : "Category"}
            </th>
            {data.series.map((series) => (
              <th key={series.name} className="px-2 py-1 text-right font-medium">
                {series.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.categories.map((category, index) => (
            <tr key={category} className="border-border/60 border-t">
              <td className="px-2 py-1">{category}</td>
              {data.series.map((series) => (
                <td key={series.name} className="px-2 py-1 text-right tabular-nums">
                  {series.values[index] ?? "-"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function describeBindings(spec: VisualSpec): string {
  const parts = spec.bindings.map((binding) => {
    const name = shortName(binding.field);
    // A column in the value slot is aggregated, and the reader is told how,
    // because "Amount" and "Sum of Amount" are not the same thing.
    if (binding.role === "value" && binding.field !== name) {
      const aggregation = binding.aggregation ?? "sum";
      return `${binding.slot}: ${aggregationName(aggregation)} of ${name}`;
    }
    return `${binding.slot}: ${name}`;
  });
  return parts.length > 0 ? parts.join(" | ") : "No fields bound";
}

/** The name of a field without the table it lives in. */
function shortName(field: string): string {
  const parts = field.split(".");
  return parts[parts.length - 1];
}

/** How an aggregation is written in a sentence. */
function aggregationName(aggregation: string): string {
  switch (aggregation) {
    case "avg":
      return "Average";
    case "min":
      return "Minimum";
    case "max":
      return "Maximum";
    case "count":
      return "Count";
    case "distinctCount":
      return "Distinct count";
    case "countRows":
      return "Rows";
    default:
      return "Sum";
  }
}
