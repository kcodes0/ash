export class AshError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AshError";
  }
}

export function assertCondition(
  condition: unknown,
  message: string,
  code: string,
  details?: Record<string, unknown>,
): asserts condition {
  if (!condition) {
    throw new AshError(message, code, details);
  }
}
