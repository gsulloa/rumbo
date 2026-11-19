export type ImportErrorCode = "invalid" | "usage" | "config" | "user_not_found" | "write";

export const EXIT_CODES = {
  ok: 0,
  invalid: 1,
  usage: 2,
  config: 2,
  user_not_found: 3,
  write: 4,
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
