"use client";

// The model panel.
//
// It shows the relationships between tables. A relationship is not just a
// join: its cross-filter direction decides which way a filter travels, and
// that is what makes a slicer in one table narrow a visual built on another.

import * as React from "react";
import { ArrowRight, Link2 } from "lucide-react";

import { cn } from "@/lib/utils";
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
}

export function ModelPanel({
  relationships,
  measures,
  columns,
  onAddMeasure,
  onAddRelationship,
}: ModelPanelProps) {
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
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
