export const scales = [0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8, 16, 32];

// Fit 只缩小大图，图标保持原始大小。为棋盘格两边各留 8 点。
export function fitScale(w: number, h: number, width: number, height: number) {
  return Math.max(0, Math.min(1, (w - 16) / width, (h - 16) / height));
}
export function zoomStep(scale: number, direction: number) {
  if (direction > 0) {
    const index = scales.findIndex((v) => v > scale);
    return index < 0 ? scales.length - 1 : index;
  }
  const index = scales.findIndex((v) => v >= scale);
  return index < 0 ? scales.length - 1 : Math.max(0, index - 1);
}
