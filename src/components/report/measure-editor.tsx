"use client";

// The measure editor.
//
// A measure is a named formula. The editor collects the two parts, says
// whether the formula can be used, and hands the finished measure back.
// The check is the same one the engine makes, so a measure that is accepted
// here is a measure that runs.
//
// The editor makes a new measure and changes an existing one. Which of the
// two it does is decided by the panel that owns it, because the panel is the
// one that knows which measure the reader chose.

import * as React from "react";
import { Check, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkMeasure, makeMeasure } from "@/expr/measure";
import type { Column, Measure } from "@/src/engine/model";

export interface MeasureEditorProps {
  /** The measures that already exist. */
  measures: Measure[];
  /** The columns of each table, so that the formula can be checked. */
  columns: Map<string, Map<string, Column>>;
  /** Called with the measure to add. */
  onAdd: (measure: Measure) => void;
  /** Called with the previous name and the measure that replaces it. */
  onUpdate?: (previousName: string, measure: Measure) => void;
  /** The measure being changed, if any. */
  editing?: Measure | null;
  /** Called when the editor is opened for a measure, or closed. */
  onEditingChange?: (measure: Measure | null) => void;
}

export function MeasureEditor({
  measures,
  columns,
  onAdd,
  onUpdate,
  editing = null,
  onEditingChange,
}: MeasureEditorProps) {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [expression, setExpression] = React.useState("");

  // The panel asks for a measure to be changed, and the form is filled
  // with it. A measure that is asked for a second time is filled again,
  // so a change to it is not lost.
  React.useEffect(() => {
    if (!editing) return;
    setName(editing.name);
    setExpression(editing.expression);
    setOpen(true);
  }, [editing]);

  const taken = measures.some(
    (measure) =>
      measure.name.toLowerCase() === name.trim().toLowerCase() &&
      measure.name !== editing?.name,
  );
  const check = checkMeasure(name, expression, columns);
  const ready = check.ok && !taken;

  const close = () => {
    setOpen(false);
    setName("");
    setExpression("");
    onEditingChange?.(null);
  };

  const startNew = () => {
    setName("");
    setExpression("");
    setOpen(true);
    onEditingChange?.(null);
  };

  const submit = () => {
    if (!ready) return;
    if (editing && onUpdate) {
      onUpdate(editing.name, makeMeasure(name, expression));
    } else {
      onAdd(makeMeasure(name, expression));
    }
    close();
  };

  if (!open) {
    return (
      <Button
        data-testid="new-measure"
        variant="outline"
        size="sm"
        className="w-full"
        onClick={startNew}
      >
        <Plus />
        New measure
      </Button>
    );
  }

  return (
    <div
      data-testid="measure-editor"
      className="border-border flex flex-col gap-2 rounded-md border p-2.5"
    >
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium">
          {editing ? `Edit "${editing.name}"` : "New measure"}
        </p>
        <button
          type="button"
          data-testid="close-measure-editor"
          aria-label="Close the measure editor"
          onClick={close}
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <Input
        data-testid="measure-name"
        placeholder="Total sales"
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="h-8 text-xs"
        aria-label="The name of the measure"
      />

      <textarea
        data-testid="measure-expression"
        placeholder="SUM(Sales.Amount)"
        value={expression}
        onChange={(event) => setExpression(event.target.value)}
        rows={3}
        spellCheck={false}
        className="border-input bg-background focus-visible:ring-ring w-full resize-none rounded-md border px-2 py-1.5 font-mono text-xs focus-visible:ring-2 focus-visible:outline-none"
        aria-label="The formula of the measure"
      />

      {name.trim() !== "" && expression.trim() !== "" ? (
        <p
          data-testid="measure-message"
          className={
            ready
              ? "text-muted-foreground flex items-center gap-1 text-xs"
              : "text-destructive text-xs"
          }
        >
          {ready ? <Check className="size-3" /> : null}
          {taken ? "A measure with that name already exists." : check.message}
        </p>
      ) : null}

      <Button
        data-testid="save-measure"
        size="sm"
        disabled={!ready}
        onClick={submit}
      >
        {editing ? "Save measure" : "Add measure"}
      </Button>
    </div>
  );
}
