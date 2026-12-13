"use client";

// The properties pane.
//
// This is where a field is bound to a slot. The bindings shown here are the
// whole point of the project: a visual does not hold a query, it holds a set
// of named bindings, and the resolver turns those into a query plan.

import * as React from "react";

import { cn } from "@/lib/utils";
import { DRAG_MIME } from "@/components/report/field-list";
import type { FieldDescriptor, VisualSpec } from "@/lib/visual/spec";
import { qualifiedName } from "@/lib/visual/spec";

export interface PropertiesPaneProps {
  spec: VisualSpec | null;
  fields: FieldDescriptor[];
  /**
   * The field the user has picked in the field list.
   *
   * A slot binds it when it is clicked, which is the way in for anyone who
   * cannot drag: the list is the source and the slot is the target, and
   * either of them can be reached with the keyboard.
   */
  pendingField?: string | null;
  onBindingChange: (slot: string, role: string, field: string | null) => void;
  /** Called when the aggregation of a value slot is changed. */
  onAggregationChange?: (slot: string, role: string, aggregation: string | null) => void;
  /** Called when a slot binds the picked field, so the pick is cleared. */
  onPendingUsed?: () => void;
  /** Called when the title of the visual is changed. */
  onTitleChange?: (title: string) => void;
}

/**
 * The slots a visual of each kind offers, in the order they are shown.
 *
 * Only the slots that change the chart are offered. A slot that the chart
 * ignores would be a promise the interface does not keep.
 */
const SLOTS_BY_TYPE: Record<string, { slot: string; role: string; label: string }[]> = {
  bar: [
    { slot: "x", role: "axis", label: "Axis" },
    { slot: "y", role: "value", label: "Value" },
    { slot: "series", role: "series", label: "Series" },
  ],
  line: [
    { slot: "x", role: "axis", label: "Axis" },
    { slot: "y", role: "value", label: "Value" },
    { slot: "series", role: "series", label: "Series" },
  ],
  pie: [
    { slot: "category", role: "axis", label: "Category" },
    { slot: "value", role: "value", label: "Value" },
  ],
  table: [
    { slot: "column", role: "detail", label: "Columns" },
    { slot: "value", role: "value", label: "Value" },
  ],
};

export function PropertiesPane({
  spec,
  fields,
  pendingField,
  onBindingChange,
  onAggregationChange,
  onPendingUsed,
  onTitleChange,
}: PropertiesPaneProps) {
  if (!spec) {
    return (
      <div
        data-testid="visual-properties"
        className="text-muted-foreground flex h-full items-center justify-center p-6 text-center text-xs"
      >
        Select a visual to change its fields.
      </div>
    );
  }

  const slots = SLOTS_BY_TYPE[spec.type] ?? [];

  return (
    <div data-testid="visual-properties" className="flex h-full flex-col">
      <div className="border-border flex items-center justify-between border-b px-4 py-3">
        <div>
          <p className="text-sm font-medium">{spec.title ?? spec.type}</p>
          <p className="text-muted-foreground text-xs capitalize">{spec.type} visual</p>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4">
        {onTitleChange ? (
          <div className="mb-4">
            <label
              htmlFor="visual-title"
              className="text-muted-foreground mb-1 block text-xs font-medium"
            >
              Title
            </label>
            <input
              id="visual-title"
              data-testid="visual-title"
              value={spec.title ?? ""}
              onChange={(event) => onTitleChange(event.target.value)}
              className="border-input bg-background focus-visible:ring-ring h-8 w-full rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
            />
          </div>
        ) : null}

        <p className="text-muted-foreground mb-3 text-xs">
          Drag a field into a slot, or pick a field on the left and click the
          slot. The slot decides how the field is used: an axis groups, a
          value aggregates.
        </p>

        <div className="flex flex-col gap-3">
          {slots.map((slot) => {
            const binding = spec.bindings.find((entry) => entry.slot === slot.slot);
            return (
              <SlotBinding
                key={slot.slot}
                slot={slot.slot}
                role={slot.role}
                label={slot.label}
                field={binding?.field ?? null}
                aggregation={binding?.aggregation ?? null}
                fields={fields}
                pendingField={pendingField ?? null}
                onChange={onBindingChange}
                onAggregationChange={onAggregationChange}
                onPendingUsed={onPendingUsed}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface SlotBindingProps {
  slot: string;
  role: string;
  label: string;
  field: string | null;
  /** The aggregation the visual asks for, when it asks for one. */
  aggregation?: string | null;
  fields: FieldDescriptor[];
  /** The field picked in the field list, waiting for a slot. */
  pendingField: string | null;
  onChange: (slot: string, role: string, field: string | null) => void;
  onAggregationChange?: (slot: string, role: string, aggregation: string | null) => void;
  onPendingUsed?: () => void;
}

function SlotBinding({
  slot,
  role,
  label,
  field,
  aggregation,
  fields,
  pendingField,
  onChange,
  onAggregationChange,
  onPendingUsed,
}: SlotBindingProps) {
  const id = `slot-${slot}`;
  const grouped = groupFields(fields);
  const [over, setOver] = React.useState(false);
  // A picked field is offered to the slot, so the user can see what a click
  // would do before making it.
  const offered = pendingField !== null && pendingField !== field;

  return (
    <div
      data-testid="slot-binding"
      data-slot={slot}
      data-role={role}
      onDragOver={(event) => {
        // The drop is only offered when a field is being carried, so that
        // dragging something else over a slot does not light it up.
        if (!event.dataTransfer.types.includes(DRAG_MIME)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const dropped = event.dataTransfer.getData(DRAG_MIME);
        if (!dropped) return;
        onChange(slot, role, dropped);
      }}
      onClick={() => {
        if (!pendingField) return;
        onChange(slot, role, pendingField);
        onPendingUsed?.();
      }}
      className={cn(
        "rounded-md border p-2 transition-colors",
        over
          ? "border-ring bg-accent/60 ring-ring/20 ring-2"
          : "border-border",
        offered && "border-ring/60 cursor-pointer",
      )}
    >
      <label
        htmlFor={id}
        className="text-muted-foreground mb-1 block text-xs font-medium"
      >
        {label}
        <span className="ml-1 opacity-60">({role})</span>
      </label>
      <select
        id={id}
        value={field ?? ""}
        onChange={(event) =>
          onChange(slot, role, event.target.value === "" ? null : event.target.value)
        }
        className="border-input bg-background focus-visible:ring-ring h-8 w-full rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
      >
        <option value="">Not bound</option>
        {grouped.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.fields.map((entry) => (
              <option key={qualifiedName(entry)} value={qualifiedName(entry)}>
                {entry.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {field ? (
        <p className="text-muted-foreground mt-1 truncate text-xs">
          {describeField(field, fields)}
        </p>
      ) : null}
      {field && role === "value" && isPlainColumn(field, fields) ? (
        <div className="mt-1.5">
          <label
            htmlFor={`${id}-aggregation`}
            className="text-muted-foreground mb-1 block text-[10px] font-medium"
          >
            Aggregate as
          </label>
          <select
            id={`${id}-aggregation`}
            data-testid={`slot-aggregation-${slot}`}
            value={aggregation ?? ""}
            onChange={(event) =>
              onAggregationChange?.(
                slot,
                role,
                event.target.value === "" ? null : event.target.value,
              )
            }
            className="border-input bg-background focus-visible:ring-ring h-7 w-full rounded-md border px-2 text-xs focus-visible:ring-2 focus-visible:outline-none"
          >
            <option value="">Sum (the default)</option>
            {AGGREGATIONS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}

/** The aggregations a value can be computed with. */
const AGGREGATIONS = [
  { value: "sum", label: "Sum" },
  { value: "avg", label: "Average" },
  { value: "min", label: "Minimum" },
  { value: "max", label: "Maximum" },
  { value: "count", label: "Count" },
  { value: "distinctCount", label: "Distinct count" },
];

/** Whether a field is a column rather than a measure. */
function isPlainColumn(
  field: string,
  fields: FieldDescriptor[],
): boolean {
  const found = fields.find((entry) => qualifiedName(entry) === field);
  return found !== undefined && found.kind === "column";
}

function groupFields(fields: FieldDescriptor[]) {
  const measures = fields.filter((field) => field.kind === "measure");
  const columns = fields.filter((field) => field.kind === "column");
  const groups: { label: string; fields: FieldDescriptor[] }[] = [];
  if (measures.length > 0) groups.push({ label: "Measures", fields: measures });
  if (columns.length > 0) groups.push({ label: "Columns", fields: columns });
  return groups;
}

function describeField(
  field: string,
  fields: FieldDescriptor[],
): string {
  const found = fields.find((entry) => qualifiedName(entry) === field);
  if (!found) return field;
  return cn(found.table, "·", found.kind, "·", found.type);
}

/**
 * The name a field is shown under.
 *
 * A field in the value slot is aggregated, and the reader is told how:
 * "Amount" and "Sum of Amount" are not the same thing, and a card that
 * says only "Amount" leaves the reader guessing what the chart sums.
 */
export function displayName(
  field: string,
  fields: FieldDescriptor[],
  role: string,
): string {
  const found = fields.find((entry) => qualifiedName(entry) === field);
  if (!found) return field;
  // A measure is already a computed number, so it is named as it is.
  if (found.kind === "measure") return found.name;
  if (role !== "value") return found.name;
  return `Sum of ${found.name}`;
}
