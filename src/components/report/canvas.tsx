"use client";

// The report canvas.
//
// The canvas is a grid. It knows where each visual sits, and nothing about
// what the visual shows. Selecting a visual is a local state change; it
// does not re-render the canvas, because the canvas does not depend on the
// selection.

import * as React from "react";
import { useCallback, useMemo, useState } from "react";
import {
  BarChart3,
  LineChart,
  PieChart,
  Table2,
  GripVertical,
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
}

export function ReportCanvas({
  visuals,
  selectedId,
  onSelect,
  onAdd,
  onRemove,
  canAdd,
}: ReportCanvasProps) {
  const ordered = useMemo(
    () => [...visuals].sort((a, b) => a.row - b.row || a.column - b.column),
    [visuals],
  );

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
          <div className="grid grid-cols-6 gap-4">
            {ordered.map((visual) => (
              <VisualCard
                key={visual.id}
                visual={visual}
                selected={visual.id === selectedId}
                onSelect={onSelect}
                onRemove={onRemove}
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
}

function VisualCard({ visual, selected, onSelect, onRemove }: VisualCardProps) {
  const Icon = VISUAL_ICONS[visual.spec.type] ?? BarChart3;

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onSelect(visual.id);
      }
    },
    [onSelect, visual.id],
  );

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
      style={{
        gridColumn: `span ${visual.width}`,
        gridRow: `span ${visual.height}`,
      }}
      className={cn(
        "bg-card flex min-h-40 flex-col rounded-lg border transition-shadow",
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
        <GripVertical className="text-muted-foreground/50 size-4 shrink-0" />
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
    </div>
  );
}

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
    return <DataTable data={visual.state.data} />;
  }

  return (
    <Chart
      type={visual.spec.type}
      data={visual.state.data}
      chartId={visual.id}
    />
  );
}

function DataTable({ data }: { data: VisualData }) {
  return (
    <div data-testid="data-table" className="h-full overflow-auto">
      <table className="w-full text-xs">
        <thead className="bg-muted/50 sticky top-0">
          <tr>
            <th className="px-2 py-1 text-left font-medium">Category</th>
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
