import { View } from "nsh";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";

export interface CommitGraphRow {
  nodeLane: number;
  topLanes: number[];
  bottomLanes: number[];
  parentLanes: number[];
  laneCount: number;
}

function laneColor(lane: number) {
  return color((`g${lane % 4 + 1}`) as "g1" | "g2" | "g3" | "g4");
}

/** Draws the Rust-computed commit DAG lanes with theme graph tokens. */
export function CommitGraph(props: { row: CommitGraphRow; active?: boolean }) {
  const height = metrics.historyRowHeight;
  const laneWidth = metrics.historyGraphLaneWidth;
  const nodeSize = metrics.historyGraphNodeSize;
  const middle = height / 2;
  const radius = nodeSize / 2;
  const width = Math.max(laneWidth, Math.min(props.row.laneCount * laneWidth, 180));
  return (
    <View class="relative h-full shrink-0 overflow-hidden" style={{ width }}>
      {props.row.topLanes.map((lane) => {
        const x = lane * laneWidth + laneWidth / 2;
        const lineHeight = lane === props.row.nodeLane ? middle - radius : middle;
        return lineHeight > 0 ? <View key={`top:${lane}`} class="absolute" style={{ left: x, top: 0, width: 1, height: lineHeight, backgroundColor: laneColor(lane) }} /> : null;
      })}
      {props.row.bottomLanes.map((lane) => {
        const x = lane * laneWidth + laneWidth / 2;
        const top = lane === props.row.nodeLane ? middle + radius : middle;
        return top < height ? <View key={`bottom:${lane}`} class="absolute" style={{ left: x, top, width: 1, height: height - top, backgroundColor: laneColor(lane) }} /> : null;
      })}
      {props.row.parentLanes.map((lane) => {
        const nodeX = props.row.nodeLane * laneWidth + laneWidth / 2;
        const parentX = lane * laneWidth + laneWidth / 2;
        const left = lane < props.row.nodeLane ? parentX : nodeX + radius;
        const right = lane < props.row.nodeLane ? nodeX - radius : parentX;
        return <View key={`parent:${lane}`} class="absolute" style={{ left, top: middle, width: Math.max(0, right - left), height: 1, backgroundColor: laneColor(props.row.nodeLane) }} />;
      })}
      <View class="absolute rounded-full" style={{ left: props.row.nodeLane * laneWidth + laneWidth / 2 - radius, top: middle - radius, width: nodeSize, height: nodeSize, backgroundColor: props.active ? color("accent-2") : laneColor(props.row.nodeLane) }} />
    </View>
  );
}
