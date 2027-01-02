export const frequencies = ["Never", "Weekly", "Launch"] as const;
export type Frequency = (typeof frequencies)[number];
export function frequency(value: unknown): Frequency {
  const normalized = value === "Every launch" ? "Launch" : value;
  return frequencies.find((option) => option === normalized) ?? "Weekly";
}
export function due(mode: Frequency, last: number, now: number) {
  if (mode === "Never") return false;
  return (
    mode === "Launch" ||
    !Number.isFinite(last) ||
    last <= 0 ||
    last > now ||
    now - last >= 7 * 86400000
  );
}
