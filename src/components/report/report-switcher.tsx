"use client";

// The list of reports.
//
// A reader may work on more than one report, so the report that is open is
// named in the header and the others are one click away. The list says how
// many reports there are, so a reader who thinks they have lost one can
// see that it is still there.
//
// A list of choices is a select element, so the browser's own control is
// used rather than a made-up one. It works with the keyboard and on a
// touch screen without anything extra.

import * as React from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ReportEntry } from "@/lib/report/library";

export interface ReportSwitcherProps {
  /** The reports the reader has. */
  entries: ReportEntry[];
  /** The id of the report that is open. */
  currentId: string | null;
  /** Called with the id of the report to open. */
  onOpen: (id: string) => void;
  /** Called when the reader asks for a new report. */
  onNew: () => void;
}

export function ReportSwitcher({
  entries,
  currentId,
  onOpen,
  onNew,
}: ReportSwitcherProps) {
  const current = entries.find((entry) => entry.id === currentId);
  return (
    <div className="flex items-center gap-1">
      <label htmlFor="report-picker" className="sr-only">
        The report that is open
      </label>
      <select
        id="report-picker"
        data-testid="report-switcher"
        value={currentId ?? ""}
        onChange={(event) => onOpen(event.target.value)}
        className={cn(
          "border-input bg-background focus-visible:ring-ring h-8 max-w-48 rounded-md border px-2 text-xs",
          "focus-visible:ring-2 focus-visible:outline-none",
        )}
      >
        {entries.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.name}
          </option>
        ))}
      </select>
      <Button
        data-testid="new-report"
        variant="ghost"
        size="sm"
        onClick={onNew}
        aria-label="Start a new report"
      >
        New report
      </Button>
    </div>
  );
}
