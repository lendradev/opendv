// Lexer for the OpenDV formula language.
//
// The lexer is hand-written and surface-specific: it turns source text into
// tokens. Nothing here knows about semantics, so a future DAX-shaped surface
// can reuse the AST and the evaluator and replace only this file and the
// parser.

export type TokenType =
  | 'number'
  | 'string'
  | 'identifier'
  | 'operator'
  | 'punctuation'
  | 'eof';

export interface Token {
  type: TokenType;
  /** The raw source text of the token. */
  text: string;
  start: number;
  end: number;
}

export interface LexResult {
  tokens: Token[];
  /** The error that stopped the lexer, if any. */
  error?: { message: string; position: number };
}

const PUNCTUATION = new Set(['(', ')', ',', '.', '[', ']']);
const MULTI_CHAR_OPERATORS = ['&&', '||', '!=', '<=', '>='];
const SINGLE_CHAR_OPERATORS = new Set(['+', '-', '*', '/', '%', '^', '&', '=', '<', '>', '!']);

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch);
}

export function tokenize(source: string): LexResult {
  const tokens: Token[] = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i];

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }

    // Line comment: // to end of line.
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }

    // Block comment: /* ... */, nestable.
    if (ch === '/' && source[i + 1] === '*') {
      const start = i;
      let depth = 0;
      while (i < source.length) {
        if (source[i] === '/' && source[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (source[i] === '*' && source[i + 1] === '/') {
          depth -= 1;
          i += 2;
          if (depth === 0) break;
        } else {
          i += 1;
        }
      }
      if (depth !== 0) {
        return { tokens, error: { message: 'Unterminated block comment.', position: start } };
      }
      continue;
    }

    // Number: 123, 1.5, .5
    if (isDigit(ch) || (ch === '.' && isDigit(source[i + 1] ?? ''))) {
      const start = i;
      while (i < source.length && isDigit(source[i])) i += 1;
      if (source[i] === '.' && isDigit(source[i + 1] ?? '')) {
        i += 1;
        while (i < source.length && isDigit(source[i])) i += 1;
      }
      const text = source.slice(start, i);
      if (!Number.isFinite(Number(text))) {
        return { tokens, error: { message: `Invalid number literal "${text}".`, position: start } };
      }
      tokens.push({ type: 'number', text, start, end: i });
      continue;
    }

    // Bracketed name: [Total Sales].
    //
    // A name that is not a plain identifier is written in brackets, so that
    // a measure called "Total Sales" can be read as one name rather than as
    // two words.
    if (ch === '[') {
      const start = i;
      i += 1;
      let out = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === ']') {
          i += 1;
          closed = true;
          break;
        }
        if (c === ']' && source[i + 1] === ']') {
          out += ']';
          i += 2;
          continue;
        }
        out += c;
        i += 1;
      }
      if (!closed) {
        return { tokens, error: { message: 'Unterminated bracketed name.', position: start } };
      }
      tokens.push({ type: 'identifier', text: out, start, end: i });
      continue;
    }

    // String: "..." with \" and \\ escapes.
    if (ch === '"') {
      const start = i;
      i += 1;
      let out = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === '\\' && i + 1 < source.length) {
          const esc = source[i + 1];
          if (esc === 'n') out += '\n';
          else if (esc === 't') out += '\t';
          else if (esc === 'r') out += '\r';
          else if (esc === '"') out += '"';
          else if (esc === '\\') out += '\\';
          else out += esc;
          i += 2;
          continue;
        }
        if (c === '"') {
          i += 1;
          closed = true;
          break;
        }
        out += c;
        i += 1;
      }
      if (!closed) {
        return { tokens, error: { message: 'Unterminated string literal.', position: start } };
      }
      tokens.push({ type: 'string', text: out, start, end: i });
      continue;
    }

    // Identifier or keyword.
    if (isIdentStart(ch)) {
      const start = i;
      while (i < source.length && isIdentPart(source[i])) i += 1;
      tokens.push({ type: 'identifier', text: source.slice(start, i), start, end: i });
      continue;
    }

    // Multi-character operators.
    const two = source.slice(i, i + 2);
    if (MULTI_CHAR_OPERATORS.includes(two)) {
      tokens.push({ type: 'operator', text: two, start: i, end: i + 2 });
      i += 2;
      continue;
    }

    if (SINGLE_CHAR_OPERATORS.has(ch)) {
      tokens.push({ type: 'operator', text: ch, start: i, end: i + 1 });
      i += 1;
      continue;
    }

    if (PUNCTUATION.has(ch)) {
      tokens.push({ type: 'punctuation', text: ch, start: i, end: i + 1 });
      i += 1;
      continue;
    }

    return {
      tokens,
      error: { message: `Unexpected character "${ch}".`, position: i },
    };
  }

  tokens.push({ type: 'eof', text: '', start: source.length, end: source.length });
  return { tokens };
}
