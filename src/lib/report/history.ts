// The history of a report.
//
// Every change to a report is a step. The steps are kept so that a change
// can be taken back, and so that a change taken back can be made again.
//
// The history is a stack of snapshots rather than a list of differences: a
// report is small, and a snapshot cannot be wrong in the way a difference
// can.

import type { Model } from "@/src/engine/model";
import type { FieldDescriptor, VisualSpec } from "@/lib/visual/spec";
import type { ReportFilter } from "@/lib/report/filters";
import type { StoredSource } from "@/lib/report/storage";

/** The part of a report that can be changed. */
export interface ReportState {
  model: Model | null;
  visuals: {
    id: string;
    spec: VisualSpec;
    column: number;
    row: number;
    width: number;
    height: number;
  }[];
  fields: FieldDescriptor[];
  /** The filters the reader had set. */
  filters: ReportFilter[];
  /**
   * The text of each file that was opened, by table name.
   *
   * The files belong to the report: a report that remembers its model but
   * not its file describes tables the engine no longer holds, and the
   * visuals stop working.
   */
  sources: Record<string, StoredSource>;
}

/** How many steps are kept. */
export const HISTORY_LIMIT = 50;

/**
 * The history of a report.
 *
 * The history is held in a ref rather than in state, because it is not
 * something the interface draws: it is a record of what happened.
 */
export class History {
  /** The steps that can still be taken back. */
  private past: ReportState[] = [];

  /** The steps that can be made again. */
  private future: ReportState[] = [];

  /** The step the report is at now. */
  private present: ReportState | null = null;

  /**
   * Records a change.
   *
   * A change that leaves the report as it was is not recorded, so that
   * taking it back and making it again does not fill the history with
   * steps that do nothing.
   *
   * A report that holds no model is not a step. A page that opens reads
   * its report back asynchronously, so the first thing it records is a
   * report that holds nothing - and a step back to that empties the
   * report and writes the emptiness down. Such a state is never recorded,
   * so the history starts at the first report that actually holds
   * something.
   */
  record(state: ReportState): void {
    if (!state.model) return;
    if (this.present && sameState(this.present, state)) return;
    if (this.present) {
      this.past.push(this.present);
      if (this.past.length > HISTORY_LIMIT) this.past.shift();
    }
    this.present = state;
    // A change made after taking one back means the taken-back step is
    // not coming back.
    this.future = [];
  }

  /** Whether a step can be taken back. */
  canUndo(): boolean {
    return this.past.length > 0;
  }

  /** Whether a step can be made again. */
  canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Takes a step back, and answers the report as it was. */
  undo(): ReportState | null {
    const previous = this.past.pop();
    if (!previous) return null;
    if (this.present) this.future.push(this.present);
    this.present = previous;
    return previous;
  }

  /** Makes a step again, and answers the report as it was. */
  redo(): ReportState | null {
    const next = this.future.pop();
    if (!next) return null;
    if (this.present) this.past.push(this.present);
    this.present = next;
    return next;
  }
}

/**
 * Whether two states of a report are the same.
 *
 * The report is compared through what it says rather than through the
 * objects that hold it, because a change that only replaces an object with
 * an equal one is not a change the user made.
 */
export function sameState(left: ReportState, right: ReportState): boolean {
  return (
    left.model === right.model &&
    sameFields(left.fields, right.fields) &&
    sameFilters(left.filters, right.filters) &&
    sameSources(left.sources, right.sources) &&
    left.visuals.length === right.visuals.length &&
    left.visuals.every((visual, index) => {
      const other = right.visuals[index];
      return (
        visual.id === other.id &&
        visual.column === other.column &&
        visual.row === other.row &&
        visual.width === other.width &&
        visual.height === other.height &&
        sameSpec(visual.spec, other.spec)
      );
    })
  );
}

function sameSources(
  left: Record<string, StoredSource>,
  right: Record<string, StoredSource>,
): boolean {
  const leftNames = Object.keys(left).sort();
  const rightNames = Object.keys(right).sort();
  return (
    leftNames.length === rightNames.length &&
    leftNames.every((name, index) => {
      const other = rightNames[index];
      return name === other && sameSource(left[name], right[other]);
    })
  );
}

/**
 * Whether two copies of a file are the same file.
 *
 * A file is compared by its shape and by its text. A file that was read
 * from a JSON file holds the CSV it was turned into, so the two are the
 * same file when they hold the same rows.
 */
function sameSource(left: StoredSource, right: StoredSource): boolean {
  if (left.kind !== right.kind) return false;
  return left.text === right.text;
}

function sameFilters(left: ReportFilter[], right: ReportFilter[]): boolean {
  return (
    left.length === right.length &&
    left.every((filter, index) => {
      const other = right[index];
      return (
        filter.table === other.table &&
        filter.column === other.column &&
        filter.operator === other.operator &&
        filter.values.length === other.values.length &&
        filter.values.every((value, valueIndex) => value === other.values[valueIndex])
      );
    })
  );
}

function sameFields(left: FieldDescriptor[], right: FieldDescriptor[]): boolean {
  return (
    left.length === right.length &&
    left.every((field, index) => {
      const other = right[index];
      return (
        field.name === other.name &&
        field.table === other.table &&
        field.kind === other.kind &&
        field.type === other.type
      );
    })
  );
}

function sameSpec(left: VisualSpec, right: VisualSpec): boolean {
  return (
    left.type === right.type &&
    left.title === right.title &&
    left.bindings.length === right.bindings.length &&
    left.bindings.every((binding, index) => {
      const other = right.bindings[index];
      return (
        binding.slot === other.slot &&
        binding.role === other.role &&
        binding.field === other.field &&
        (binding.aggregation ?? null) === (other.aggregation ?? null)
      );
    })
  );
}
