/** Parse the workspace's stored units before formatting a duration for display. */
export function parseDurationMs(duration: string): number {
  const match =
    /^\s*(?:(\d+(?:[.,]\d+)?)\s*m(?!s)\s*)?(?:(\d+(?:[.,]\d+)?)\s*s\s*)?(?:(\d+(?:[.,]\d+)?)\s*ms)?\s*$/i.exec(
      duration
    );
  if (!match) return 0;
  const part = (index: number) => Number(match[index]?.replace(",", ".") ?? 0);
  const total = part(1) * 60000 + part(2) * 1000 + part(3);
  return Number.isFinite(total) ? Math.round(total * 1000) / 1000 : 0;
}

export function parseDurationSeconds(duration: string): number {
  return parseDurationMs(duration) / 1000;
}
