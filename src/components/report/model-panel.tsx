"use client";

// The model panel.
//
// It shows the relationships between tables. A relationship is not just a
// join: its cross-filter direction decides which way a filter travels, and
// that is what makes a slicer in one table narrow a visual built on another.

import * as React from "react";
import { ArrowRight, Link2, Pencil, Trash2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MeasureEditor } from "@/components/report/measure-editor";
import { RelationshipEditor } from "@/components/report/relationship-editor";
import type { Column, Measure, Relationship } from "@/src/engine/model";

export interface RelationshipSummary {
  name: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  crossFilter: "single" | "both";
}

export interface ModelPanelProps {
  relationships: RelationshipSummary[];
  measures: { name: string; expression: string }[];
  /** The columns of each table, so that a formula can be checked. */
  columns: Map<string, Map<string, Column>>;
  /** Called with the measure to add. */
  onAddMeasure: (measure: Measure) => void;
  /** Called with the relationship to add. */
  onAddRelationship: (relationship: Relationship) => void;
  /** Called with the name of the measure to remove. */
  onRemoveMeasure: (name: string) => void;
  /** Called with the name of the relationship to remove. */
  onRemoveRelationship: (name: string) => void;
  /** Called with the previous name and the measure that replaces it. */
  onUpdateMeasure?: (previousName: string, measure: Measure) => void;
}

export function ModelPanel({
  relationships,
  measures,
  columns,
  onAddMeasure,
  onAddRelationship,
  onRemoveMeasure,
  onRemoveRelationship,
  onUpdateMeasure,
}: ModelPanelProps) {
  // The measure being changed is held here, because the editor is opened
  // from the list of measures as well as from the button that makes a new
  // one.
  const [editing, setEditing] = React.useState<Measure | null>(null);
  return (
    <div data-testid="model-panel" className="flex h-full flex-col">
      <div className="border-border border-b px-4 py-3">
        <p className="text-sm font-medium">Model</p>
        <p className="text-muted-foreground text-xs">
          How the tables are related, and what they measure.
        </p>
      </div>

      <div className="flex-1 overflow-auto p-4">
        <section>
          <h3 className="text-muted-foreground mb-2 text-xs font-medium">
            Relationships
          </h3>
          <RelationshipEditor columns={columns} onAdd={onAddRelationship} />
          {relationships.length === 0 ? (
            <p className="text-muted-foreground mt-2 text-xs">
              No relationships yet.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {relationships.map((relationship) => (
                <li
                  key={relationship.name}
                  className="border-border rounded-md border p-2.5"
                >
                  <p className="flex items-center gap-1.5 text-xs font-medium">
                    <Link2 className="size-3 shrink-0 opacity-60" />
                    {relationship.name}
                  </p>
                  <p className="text-muted-foreground mt-1 flex flex-wrap items-center gap-1 text-xs">
                    <span className="font-mono">
                      {relationship.fromTable}.{relationship.fromColumn}
                    </span>
                    <ArrowRight className="size-3 opacity-50" />
                    <span className="font-mono">
                      {relationship.toTable}.{relationship.toColumn}
                    </span>
                  </p>
                  <p className="text-muted-foreground mt-1 text-xs">
                    Filter travels{" "}
                    <span
                      className={cn(
                        "font-medium",
                        relationship.crossFilter === "both"
                          ? "text-foreground"
                          : "text-muted-foreground",
                      )}
                    >
                      {relationship.crossFilter === "both"
                        ? "in both directions"
                        : "from the one side only"}
                    </span>
                  </p>
                  <div className="mt-2 flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      data-testid={`remove-relationship-${relationship.name}`}
                      onClick={() => onRemoveRelationship(relationship.name)}
                    >
                      <Trash2 className="size-3" />
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-5">
          <h3 className="text-muted-foreground mb-2 text-xs font-medium">
            Measures
          </h3>
          <MeasureEditor
            measures={measures}
            columns={columns}
            onAdd={onAddMeasure}
            onUpdate={onUpdateMeasure}
            editing={editing}
            onEditingChange={setEditing}
          />
          {measures.length === 0 ? (
            <p className="text-muted-foreground mt-2 text-xs">
              No measures yet.
            </p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {measures.map((measure) => (
                <li
                  key={measure.name}
                  className="border-border rounded-md border p-2.5"
                >
                  <p className="text-xs font-medium">{measure.name}</p>
                  <p className="text-muted-foreground mt-1 font-mono text-xs break-words">
                    {measure.expression}
                  </p>
                  <div className="mt-2 flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      data-testid={`edit-measure-${measure.name}`}
                      onClick={() =>
                        setEditing({
                          name: measure.name,
                          expression: measure.expression,
                        })
                      }
                    >
                      <Pencil className="size-3" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      data-testid={`remove-measure-${measure.name}`}
                      onClick={() => onRemoveMeasure(measure.name)}
                    >
                      <Trash2 className="size-3" />
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
