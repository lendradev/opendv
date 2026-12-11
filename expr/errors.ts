// The error model of the OpenDV formula language.
//
// Errors are values that travel with the expression: nothing fails silently.
// A formula that divides by zero, overflows, or names something that does not
// exist produces an ExprError instead of a number that happens to be wrong.

export type ExprErrorCode =
  | 'PARSE_ERROR'
  | 'UNKNOWN_NAME'
  | 'TYPE_MISMATCH'
  | 'INVALID_ARGUMENT'
  | 'DIVIDE_BY_ZERO'
  | 'OVERFLOW'
  | 'CIRCULAR_REFERENCE'
  | 'CONTEXT_ERROR';

export interface ExprErrorInit {
  code: ExprErrorCode;
  message: string;
  /** Offset into the source text, when the error has a known position. */
  position?: number;
  /** Source text of the offending expression, when known. */
  expression?: string;
}

export class ExprError extends Error {
  readonly code: ExprErrorCode;
  readonly position?: number;
  readonly expression?: string;

  constructor(init: ExprErrorInit) {
    super(init.message);
    this.name = 'ExprError';
    this.code = init.code;
    this.position = init.position;
    this.expression = init.expression;
  }

  toJSON(): ExprErrorInit {
    return {
      code: this.code,
      message: this.message,
      ...(this.position === undefined ? {} : { position: this.position }),
      ...(this.expression === undefined ? {} : { expression: this.expression }),
    };
  }
}

export function isExprError(value: unknown): value is ExprError {
  return value instanceof ExprError;
}

export function divideByZero(expression?: string): ExprError {
  return new ExprError({
    code: 'DIVIDE_BY_ZERO',
    message: 'Division by zero.',
    ...(expression === undefined ? {} : { expression }),
  });
}

export function overflow(expression?: string): ExprError {
  return new ExprError({
    code: 'OVERFLOW',
    message: 'Numeric overflow: the result is outside the representable range.',
    ...(expression === undefined ? {} : { expression }),
  });
}

export function typeMismatch(message: string, expression?: string): ExprError {
  return new ExprError({
    code: 'TYPE_MISMATCH',
    message,
    ...(expression === undefined ? {} : { expression }),
  });
}

export function invalidArgument(message: string, expression?: string): ExprError {
  return new ExprError({
    code: 'INVALID_ARGUMENT',
    message,
    ...(expression === undefined ? {} : { expression }),
  });
}

export function unknownName(name: string, expression?: string): ExprError {
  return new ExprError({
    code: 'UNKNOWN_NAME',
    message: `Unknown name "${name}".`,
    ...(expression === undefined ? {} : { expression }),
  });
}

export function contextError(message: string, expression?: string): ExprError {
  return new ExprError({
    code: 'CONTEXT_ERROR',
    message,
    ...(expression === undefined ? {} : { expression }),
  });
}

export function circularReference(message: string, expression?: string): ExprError {
  return new ExprError({
    code: 'CIRCULAR_REFERENCE',
    message,
    ...(expression === undefined ? {} : { expression }),
  });
}

export function parseError(message: string, position?: number): ExprError {
  return new ExprError({
    code: 'PARSE_ERROR',
    message,
    ...(position === undefined ? {} : { position }),
  });
}
