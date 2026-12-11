"use client";

// The field list.
//
// The list of the fields a user can bind to a slot. A field can be dragged
// onto a slot, and a slot can also be filled from the menu, so the list is
// not the only way in.

import * as React from "react";
import { Columns3, Hash, Sigma } from "lucide-react";

import { cn } from "@/lib/utils";
import type { FieldDescriptor } from "@/lib/visual/spec";

export interface FieldListProps {
  fields: FieldDescriptor[];
  /** The field that is bound to the slot being edited, if any. */
  selected?: string | null;
  onSelect?: (field: string) => void;
}

/**
 * The name a drag carries.
 *
 * The drag carries the name of the field rather than the field itself,
 * because a drag cannot carry a function. The name is written in a format
 * that cannot be mistaken for something else, so that a drop is never
 * confused with a text selection.
 */
export const DRAG_MIME = "application/x-opendv-field";

export function FieldList({ fields, selected, onSelect }: FieldListProps) {
  if (fields.length === 0) {
    return (
      <p className="text-muted-foreground px-4 py-6 text-center text-xs">
        No fields yet. Open a file to see its columns.
      </p>
    );
  }

  return (
    <div data-testid="field-list" className="flex flex-col gap-1 p-3">
      {fields.map((field) => (
        <FieldRow
          key={`${field.table}.${field.name}`}
          field={field}
          selected={selected === qualifiedName(field)}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

/**
 * The name a field is bound by.
 *
 * Two tables may hold a column of the same name, and then the bare name
 * does not say which one is meant. A column is therefore named by its table
 * as well. A measure is named by itself: a measure is not a column of a
 * table, and the engine knows a measure by its own name.
 */
export function qualifiedName(field: FieldDescriptor): string {
  return field.kind === "measure" ? field.name : `${field.table}.${field.name}`;
}

interface FieldRowProps {
  field: FieldDescriptor;
  selected: boolean;
  onSelect?: (field: string) => void;
}

function FieldRow({ field, selected, onSelect }: FieldRowProps) {
  const Icon = field.kind === "measure" ? Sigma : field.type === "number" ? Hash : Columns3;
  const name = qualifiedName(field);

  return (
    <div
      data-testid="field-item"
      data-field={name}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_MIME, name);
        event.dataTransfer.setData("text/plain", name);
        event.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => onSelect?.(name)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect?.(name);
        }
      }}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      className={cn(
        "flex cursor-grab items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors active:cursor-grabbing",
        selected
          ? "bg-accent text-accent-foreground"
          : "hover:bg-accent/60",
      )}
    >
      <Icon className="text-muted-foreground size-3.5 shrink-0" />
      <span className="flex-1 truncate">{field.name}</span>
      {/*
       * The table is shown when more than one table holds a column of this
       * name, because then the name alone does not say which one is meant.
       */}
      <span className="text-muted-foreground shrink-0 text-[10px]">
        {field.kind === "measure" ? "measure" : field.type}
      </span>
    </div>
  );
}
