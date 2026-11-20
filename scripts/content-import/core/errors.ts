export type ImportErrorCode = "invalid" | "usage" | "config" | "user_not_found" | "write" | "tts";

export const EXIT_CODES = {
  ok: 0,
  invalid: 1,
  usage: 2,
  config: 2,
  user_not_found: 3,
  write: 4,
  tts: 5,
} as const;

export class ImportError extends Error {
  code: ImportErrorCode;

  constructor(code: ImportErrorCode, message: string) {
    super(message);
    this.name = "ImportError";
    this.code = code;
  }
}

export function exitCodeFor(e: unknown): number {
  if (e instanceof ImportError) return EXIT_CODES[e.code];
  return EXIT_CODES.write;
}

/**
 * Mensaje legible de un error. Si trae `cause` (p. ej. DrizzleQueryError, cuyo `message` incluye el
 * SQL y los parámetros), devuelve solo el mensaje de la causa.
 */
export function errorText(err: unknown): string {
  if (err instanceof ImportError) return err.message;
  if (err instanceof Error) {
    const cause = (err as { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message) return cause.message;
    return err.message;
  }
  return String(err);
}
