import { DataTable, type DataTableProps } from "nsh/base";
import { color } from "../design/colors";
import { metrics } from "../design/metrics";

export type AppTableProps<T> = DataTableProps<T>;

/** Virtualized native table with the app's row scale and semantic text color. */
export function AppTable<T>(props: AppTableProps<T>) {
  return <DataTable {...props} class={`min-h-0 min-w-0 ${props.class ?? ""}`} rowHeight={props.rowHeight ?? 28} fontSize={props.fontSize ?? metrics.bodyFont} styles={{ header: { color: color("text2") }, cell: { color: color("text") }, ...props.styles }} />;
}
