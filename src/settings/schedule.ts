export const frequencies = ["Never", "Weekly", "Every launch"] as const;
export type Frequency = (typeof frequencies)[number];
export function frequency(value: unknown): Frequency {
  return frequencies.find((option) => option === value) ?? "Weekly";
}
export function due(mode: Frequency, last: number, now: number) {
  if (mode === "Never") return false;
  return (
    mode === "Every launch" ||
    !Number.isFinite(last) ||
    last <= 0 ||
    last > now ||
    now - last >= 7 * 86400000
  );
}
