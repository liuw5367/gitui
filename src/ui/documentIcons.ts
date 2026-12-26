// 与工具栏的 24 点描边网格对齐。
function symbol(path: string) {
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${path}</svg>`,
    )
  );
}
export const Pencil = symbol('<path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"/>');
export const Eye = symbol(
  '<path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
);
