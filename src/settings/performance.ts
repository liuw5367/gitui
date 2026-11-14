export const historyDefaults = { pageSize: 200, pages: 3, statistics: true };
export type Performance = typeof historyDefaults;
export const pageSizes = [100, 200, 500],
  pageCounts = [2, 3, 5];
export function parsePerformance(data?: Partial<Performance>): Performance {
  return {
    pageSize: pageSizes.find((n) => n === data?.pageSize) ?? historyDefaults.pageSize,
    pages: pageCounts.find((n) => n === data?.pages) ?? historyDefaults.pages,
    statistics: data?.statistics !== false,
  };
}
