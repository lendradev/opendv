// The AST is the semantic core of the OpenDV formula language. It is
// deliberately independent of any surface syntax: the OpenDV surface parser
// produces these nodes, and a future DAX-shaped surface translator would
// produce the SAME nodes. Semantics live here; spelling does not.

export interface Span {
  start: number;
  end: number;
}

export type Node =
  | NumberNode
  | StringNode
  | BooleanNode
  | BlankNode
  | DateNode
  | DurationNode
  | ColumnNode
  | MeasureNode
  | IdentifierNode
  | TableNode
  | CallNode
  | BinaryNode
  | UnaryNode;

export interface NumberNode {
  kind: 'number';
  value: number;
  span: Span;
}

export interface StringNode {
  kind: 'string';
  value: string;
  span: Span;
}

export interface BooleanNode {
  kind: 'boolean';
  value: boolean;
  span: Span;
}

export interface BlankNode {
  kind: 'blank';
  span: Span;
}

export interface DateNode {
  kind: 'date';
  year: number;
  month: number;
  day: number;
  span: Span;
}

export interface DurationNode {
  kind: 'duration';
  days: number;
  hours: number;
  minutes: number;
  span: Span;
}

export interface ColumnNode {
  kind: 'column';
  table?: string;
  column: string;
  span: Span;
}

export interface MeasureNode {
  kind: 'measure';
  name: string;
  span: Span;
}

/** A bare name that has not yet been resolved to a measure or a column. */
export interface IdentifierNode {
  kind: 'identifier';
  name: string;
  span: Span;
}

export interface TableNode {
  kind: 'table';
  name: string;
  span: Span;
}

export interface CallNode {
  kind: 'call';
  name: string;
  args: Node[];
  span: Span;
}

export type BinaryOperator =
  | '+'
  | '-'
  | '*'
  | '/'
  | '%'
  | '^'
  | '&'
  | '='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | '&&'
  | '||';

export interface BinaryNode {
  kind: 'binary';
  op: BinaryOperator;
  left: Node;
  right: Node;
  span: Span;
}

export type UnaryOperator = '!' | '-' | '+';

export interface UnaryNode {
  kind: 'unary';
  op: UnaryOperator;
  operand: Node;
  span: Span;
}

export function describeNode(node: Node): string {
  switch (node.kind) {
    case 'number':
      return String(node.value);
    case 'string':
      return JSON.stringify(node.value);
    case 'boolean':
      return node.value ? 'true' : 'false';
    case 'blank':
      return 'BLANK';
    case 'date':
      return `DATE(${node.year}, ${node.month}, ${node.day})`;
    case 'duration':
      return `DURATION(${node.days}, ${node.hours}, ${node.minutes})`;
    case 'column':
      return node.table ? `${node.table}.${node.column}` : node.column;
    case 'measure':
      return node.name;
    case 'identifier':
      return node.name;
    case 'table':
      return node.name;
    case 'call':
      return `${node.name}(...)`;
    case 'binary':
      return `(${describeNode(node.left)} ${node.op} ${describeNode(node.right)})`;
    case 'unary':
      return `${node.op}${describeNode(node.operand)}`;
  }
}
