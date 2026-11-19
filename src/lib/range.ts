export type ByteRange = { start: number; end: number }; // end inclusivo

/**
 * Interpreta una cabecera `Range` (RFC 9110) para un recurso de `size` bytes.
 * `null` = servir 200 completo; "unsatisfiable" = 416.
 * public/sw.js tiene una copia de esta función; src/lib/sw-script.test.ts verifica la paridad.
 */
export function parseRange(
  header: string | null,
  size: number,
): ByteRange | "unsatisfiable" | null {
  if (!header) return null;
  const text = header.trim();
  if (!/^bytes=/i.test(text)) return null;
  if (text.includes(",")) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(text);
  if (!match) return null;
  const [, a, b] = match;
  if (a === "" && b === "") return null;
  if (size <= 0) return "unsatisfiable";
  if (a === "") {
    const n = Number(b);
    if (n === 0) return "unsatisfiable";
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(a);
  if (b === "") {
    if (start >= size) return "unsatisfiable";
    return { start, end: size - 1 };
  }
  const end = Number(b);
  if (start > end) return null;
  if (start >= size) return "unsatisfiable";
  return { start, end: Math.min(end, size - 1) };
}
