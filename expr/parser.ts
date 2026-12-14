// Parser for the OpenDV formula language.
//
// The parser produces the AST defined in ast.ts. It knows nothing about the
// model: a name that is not a keyword becomes an `identifier` node, and the
// resolver decides later whether that name is a measure, a column, or
// nothing at all.

import type { Node, Span } from './ast';
import { parseError } from './errors';
import { tokenize, type Token } from './lexer';
import { daysInMonth } from './time';
import { FIRST_YEAR, LAST_YEAR, isPossibleYear } from './calendar';

export interface ParseResult {
  ast?: Node;
  error?: { message: string; position: number };
}

class Parser {
  private readonly tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  peek(): Token {
    return this.tokens[this.pos];
  }

  private next(): Token {
    const token = this.tokens[this.pos];
    if (this.pos < this.tokens.length - 1) this.pos += 1;
    return token;
  }

  private at(text: string): boolean {
    const token = this.peek();
    return (token.type === 'operator' || token.type === 'punctuation') && token.text === text;
  }

  private eat(text: string): boolean {
    if (!this.at(text)) return false;
    this.next();
    return true;
  }

  private expect(text: string): Token {
    if (!this.at(text)) {
      const token = this.peek();
      throw parseError(
        `Expected "${text}" but found "${token.text || 'end of input'}".`,
        token.start,
      );
    }
    return this.next();
  }

  private span(start: number, end: number): Span {
    return { start, end };
  }

  parseExpression(): Node {
    return this.parseOr();
  }

  private parseOr(): Node {
    let left = this.parseAnd();
    while (this.at('||')) {
      this.next();
      const right = this.parseAnd();
      left = {
        kind: 'binary',
        op: '||',
        left,
        right,
        span: this.span(left.span.start, right.span.end),
      };
    }
    return left;
  }

  private parseAnd(): Node {
    let left = this.parseComparison();
    while (this.at('&&')) {
      this.next();
      const right = this.parseComparison();
      left = {
        kind: 'binary',
        op: '&&',
        left,
        right,
        span: this.span(left.span.start, right.span.end),
      };
    }
    return left;
  }

  private parseComparison(): Node {
    let left = this.parseAdditive();
    while (
      this.at('=') ||
      this.at('!=') ||
      this.at('<') ||
      this.at('<=') ||
      this.at('>') ||
      this.at('>=')
    ) {
      const op = this.next().text as '=' | '!=' | '<' | '<=' | '>' | '>=';
      const right = this.parseAdditive();
      left = {
        kind: 'binary',
        op,
        left,
        right,
        span: this.span(left.span.start, right.span.end),
      };
    }
    return left;
  }

  private parseAdditive(): Node {
    let left = this.parseMultiplicative();
    while (this.at('+') || this.at('-') || this.at('&')) {
      const op = this.next().text as '+' | '-' | '&';
      const right = this.parseMultiplicative();
      left = {
        kind: 'binary',
        op,
        left,
        right,
        span: this.span(left.span.start, right.span.end),
      };
    }
    return left;
  }

  private parseMultiplicative(): Node {
    let left = this.parsePower();
    while (this.at('*') || this.at('/') || this.at('%')) {
      const op = this.next().text as '*' | '/' | '%';
      const right = this.parsePower();
      left = {
        kind: 'binary',
        op,
        left,
        right,
        span: this.span(left.span.start, right.span.end),
      };
    }
    return left;
  }

  /**
   * The power operator.
   *
   * A unary minus binds tighter than the power, so -2 ^ 2 is the square of
   * -2 and not minus the square of 2. A chain of powers is read from the
   * left, the way the engine reads it.
   */
  private parsePower(): Node {
    let left = this.parseUnary();
    while (this.at('^')) {
      this.next();
      const right = this.parseUnary();
      left = {
        kind: 'binary',
        op: '^',
        left,
        right,
        span: this.span(left.span.start, right.span.end),
      };
    }
    return left;
  }

  private parseUnary(): Node {
    if (this.at('!') || this.at('-') || this.at('+')) {
      const token = this.next();
      const operand = this.parseUnary();
      return {
        kind: 'unary',
        op: token.text as '!' | '-' | '+',
        operand,
        span: this.span(token.start, operand.span.end),
      };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Node {
    const node = this.parsePrimary();
    // A dotted name may continue: `Table.Column` or `Table.Column.Field`.
    let current = node;
    while (this.at('.') && this.tokens[this.pos + 1]?.type === 'identifier') {
      this.next();
      const name = this.next();
      const table = current.kind === 'identifier' ? current.name : undefined;
      current = {
        kind: 'column',
        ...(table === undefined ? {} : { table }),
        column: name.text,
        span: this.span(current.span.start, name.end),
      };
    }
    return current;
  }

  private parsePrimary(): Node {
    const token = this.peek();

    if (token.type === 'number') {
      this.next();
      return {
        kind: 'number',
        value: Number(token.text),
        span: this.span(token.start, token.end),
      };
    }

    if (token.type === 'string') {
      this.next();
      return { kind: 'string', value: token.text, span: this.span(token.start, token.end) };
    }

    if (token.type === 'punctuation' && token.text === '(') {
      this.next();
      const expr = this.parseExpression();
      this.expect(')');
      return expr;
    }

    if (token.type === 'identifier') {
      const lowered = token.text.toLowerCase();
      const followedByParen = this.tokens[this.pos + 1]?.text === '(';

      if (lowered === 'true' || lowered === 'false') {
        this.next();
        return {
          kind: 'boolean',
          value: lowered === 'true',
          span: this.span(token.start, token.end),
        };
      }

      // BLANK and BLANK() are the same literal.
      if (lowered === 'blank') {
        this.next();
        if (followedByParen) {
          this.expect('(');
          this.expect(')');
        }
        return { kind: 'blank', span: this.span(token.start, token.end) };
      }

      if (lowered === 'not') {
        this.next();
        const operand = this.parseUnary();
        return {
          kind: 'unary',
          op: '!',
          operand,
          span: this.span(token.start, operand.span.end),
        };
      }

      if (lowered === 'date') {
        this.next();
        this.expect('(');
        const year = this.parseExpression();
        this.expect(',');
        const month = this.parseExpression();
        this.expect(',');
        const day = this.parseExpression();
        const close = this.expect(')');
        const parts = dateParts(year, month, day);
        return {
          kind: 'date',
          ...parts,
          span: this.span(token.start, close.end),
        };
      }

      if (lowered === 'duration') {
        this.next();
        this.expect('(');
        const days = this.parseExpression();
        this.expect(',');
        const hours = this.parseExpression();
        this.expect(',');
        const minutes = this.parseExpression();
        const close = this.expect(')');
        const parts = durationParts(days, hours, minutes);
        return {
          kind: 'duration',
          ...parts,
          span: this.span(token.start, close.end),
        };
      }

      if (lowered === 'table') {
        this.next();
        this.expect('(');
        const name = this.expect('identifier');
        this.expect(')');
        return { kind: 'table', name: name.text, span: this.span(token.start, name.end) };
      }

      // A call is an identifier followed by "(".
      if (followedByParen) {
        this.next();
        this.expect('(');
        const args: Node[] = [];
        if (!this.at(')')) {
          for (;;) {
            args.push(this.parseExpression());
            if (this.eat(',')) continue;
            break;
          }
        }
        const close = this.expect(')');
        return {
          kind: 'call',
          name: token.text,
          args,
          span: this.span(token.start, close.end),
        };
      }

      // A bare name: could be a measure, a column, or a table reference.
      this.next();
      return { kind: 'identifier', name: token.text, span: this.span(token.start, token.end) };
    }

    throw parseError(`Unexpected "${token.text || 'end of input'}".`, token.start);
  }
}

function dateParts(
  year: Node,
  month: Node,
  day: Node,
): { year: number; month: number; day: number } {
  const y = literalNumber(year);
  const m = literalNumber(month);
  const d = literalNumber(day);
  if (y === null || m === null || d === null) {
    throw parseError('DATE() requires three numeric literals.', year.span.start);
  }
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    throw parseError('DATE() requires integer arguments.', year.span.start);
  }
  if (m < 1 || m > 12) {
    throw parseError(`DATE() month must be between 1 and 12, got ${m}.`, month.span.start);
  }
  if (!isPossibleYear(y)) {
    throw parseError(
      `DATE() year must be between ${FIRST_YEAR} and ${LAST_YEAR}, got ${y}.`,
      year.span.start,
    );
  }
  // The day has to be a day the month has. A day of 31 in a month of 30
  // is not a date at all: the engine refuses it, and the evaluator used
  // to roll it over to the next month, so the same formula meant two
  // things.
  const length = daysInMonth(y, m);
  if (d < 1 || d > length) {
    throw parseError(`DATE() day must be between 1 and ${length}, got ${d}.`, day.span.start);
  }
  return { year: y, month: m, day: d };
}

function durationParts(
  days: Node,
  hours: Node,
  minutes: Node,
): { days: number; hours: number; minutes: number } {
  const dd = literalNumber(days);
  const hh = literalNumber(hours);
  const mm = literalNumber(minutes);
  if (dd === null || hh === null || mm === null) {
    throw parseError('DURATION() requires three numeric literals.', days.span.start);
  }
  return { days: dd, hours: hh, minutes: mm };
}

function literalNumber(node: Node): number | null {
  if (node.kind === 'number') return node.value;
  if (node.kind === 'unary' && node.op === '-' && node.operand.kind === 'number') {
    return -node.operand.value;
  }
  return null;
}

export function parse(source: string): ParseResult {
  const lex = tokenize(source);
  if (lex.error) {
    return { error: lex.error };
  }
  const parser = new Parser(lex.tokens);
  try {
    const ast = parser.parseExpression();
    const trailing = parser.peek();
    if (trailing.type !== 'eof') {
      return {
        error: {
          message: `Unexpected "${trailing.text}" after the end of the expression.`,
          position: trailing.start,
        },
      };
    }
    return { ast };
  } catch (error) {
    if (error instanceof Error && error.name === 'ExprError') {
      const position = (error as { position?: number }).position ?? 0;
      return { error: { message: error.message, position } };
    }
    if (error instanceof Error) {
      return { error: { message: error.message, position: 0 } };
    }
    return { error: { message: 'Failed to parse the expression.', position: 0 } };
  }
}
