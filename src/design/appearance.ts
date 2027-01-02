import { signal } from "nsh";

export const densities = ["Compact", "Default", "Relaxed"] as const;
export type Appearance = {
  family: string;
  size: number;
  density: (typeof densities)[number];
  motion: boolean;
  systemAccent: boolean;
};
export const standard: Appearance = {
  family: "",
  size: 13,
  density: "Default",
  motion: true,
  systemAccent: false,
};
export const appearance = signal(standard);
export function parseAppearance(data?: Partial<Appearance>): Appearance {
  const size = data?.size ?? standard.size;
  return {
    family: typeof data?.family === "string" && data.family.length < 150 ? data.family : "",
    size: Number.isInteger(size) && size >= 11 && size <= 16 ? size : standard.size,
    density: densities.find((v) => v === data?.density) ?? "Default",
    motion: data?.motion !== false,
    systemAccent: data?.systemAccent === true,
  };
}
export const uiFamily = () => appearance().family || undefined;
export function dimension(compact: number, normal: number, relaxed: number) {
  const { size, density } = appearance();
  return (
    (density === "Compact" ? compact : density === "Relaxed" ? relaxed : normal) +
    Math.max(0, size - standard.size)
  );
}
