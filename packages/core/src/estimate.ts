// How long a task should take, as people write it: `30m`, `2h`, `1h30m`.

/** The longest estimate a task can have: about a week, day and night. */
export const MAX_ESTIMATE_MINUTES = 10_000;

const ESTIMATE = /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m?)?$/i;

/** The minutes in `30m`, `2h`, `1h 30m` or a bare `45`. `null` for anything else, or out of range. */
export function parseEstimate(text: string): number | null {
  const match = ESTIMATE.exec(text.trim());
  if (!match) return null;
  const minutes = Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0);
  return minutes >= 1 && minutes <= MAX_ESTIMATE_MINUTES ? minutes : null;
}

/** `90` → `1h30m`, which `parseEstimate` reads back. */
export function formatEstimate(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours > 0 ? `${hours}h` : ''}${rest > 0 || hours === 0 ? `${rest}m` : ''}`;
}
