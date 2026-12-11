"use client";

// The canvas toolbar.
//
// The toolbar adds a visual to the canvas and removes the one that is
// selected. It sits above the canvas rather than inside it, because the
// canvas is a grid of visuals and a control among them would be mistaken
// for one.

import * as React from "react";
import { BarChart3, LineChart, PieChart, Plus, Table2, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";

/** The kinds of visual a report can hold. */
export const VISUAL_TYPES = [
  { type: "bar", label: "Bar chart", icon: BarChart3 },
  { type: "line", label: "Line chart", icon: LineChart },
  { type: "pie", label: "Pie chart", icon: PieChart },
  { type: "table", label: "Table", icon: Table2 },
] as const;

export interface CanvasToolbarProps {
  /** Called with the kind of visual to add. */
  onAdd: (type: string) => void;
  /** Called when the selected visual is to be removed. */
  onRemove: () => void;
  /** Whether a visual is selected, and so can be removed. */
  canRemove: boolean;
  /** Whether there is data to draw a visual from. */
  canAdd: boolean;
}

export function CanvasToolbar({
  onAdd,
  onRemove,
  canRemove,
  canAdd,
}: CanvasToolbarProps) {
  const menu = React.useRef<HTMLDetailsElement | null>(null);

  return (
    <div
      data-testid="canvas-toolbar"
      className="border-border flex items-center gap-2 border-b px-4 py-2"
    >
      {canAdd ? (
        <details ref={menu} className="relative">
          <summary
            data-testid="add-visual"
            className="border-input bg-background hover:bg-accent focus-visible:ring-ring inline-flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium focus-visible:ring-2 focus-visible:outline-none"
          >
            <Plus className="size-3.5" />
            Add visual
          </summary>
          <div className="border-border bg-popover absolute top-full left-0 z-20 mt-1 flex w-44 flex-col gap-0.5 rounded-md border p-1 shadow-md">
            {VISUAL_TYPES.map((entry) => {
              const Icon = entry.icon;
              return (
                <button
                  key={entry.type}
                  type="button"
                  data-testid={`add-visual-${entry.type}`}
                  onClick={() => {
                    onAdd(entry.type);
                    // The menu closes so the canvas is visible again.
                    if (menu.current) menu.current.open = false;
                  }}
                  className="hover:bg-accent flex items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs"
                >
                  <Icon className="text-muted-foreground size-3.5" />
                  {entry.label}
                </button>
              );
            })}
          </div>
        </details>
      ) : (
        <p className="text-muted-foreground text-xs">
          Open a file to add a visual.
        </p>
      )}

      <div className="flex-1" />

      {canRemove ? (
        <Button
          data-testid="remove-visual"
          variant="ghost"
          size="sm"
          onClick={onRemove}
          aria-label="Remove the selected visual"
        >
          <Trash2 />
          Remove
        </Button>
      ) : null}
    </div>
  );
}
