export type ByteRange = { start: number; end: number };

// One inclusive interval, including open ends and suffix requests. Unknown units
// fall back to a normal representation. We never construct multipart responses.
export function parseByteRange(
  value: string | undefined,
  length: number
): ByteRange | "invalid" | undefined {
  if (!value || !/^bytes=/i.test(value)) return;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!length || !match || (!match[1] && !match[2])) return "invalid";
  const first = Number(match[1]);
  const last = Number(match[2]);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return "invalid";
  if (!match[1])
    return last === 0 ? "invalid" : { start: Math.max(0, length - last), end: length - 1 };
  const end = match[2] ? Math.min(last, length - 1) : length - 1;
  return first > end ? "invalid" : { start: first, end };
}
