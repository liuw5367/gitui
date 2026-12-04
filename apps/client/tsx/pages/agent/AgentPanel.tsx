import { cleanup, effect, signal, Scroll, View } from "nsh";
import type { AppContentRef } from "app/native";
import { color } from "../../design/colors";
import { metrics } from "../../design/metrics";
import { AppButton } from "../../ui/Button";
import { AppIcon } from "../../ui/Icon";
import { MenuActionButton } from "../../ui/Menu";
import { AppText } from "../../ui/Text";
import type { AgentPanelSnapshot, AgentPanelStep } from "./types";

/** Agent plan, permissions and audit panel with Rust-owned execution and persistence. */
export function AgentPanel(props: { api: () => AppContentRef | undefined }) {
  const state = signal<AgentPanelSnapshot | undefined>(undefined);
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const raw = await api.agentSnapshot();
        if (!active || raw === lastSnapshot) return;
        lastSnapshot = raw;
        state.set(JSON.parse(raw) as AgentPanelSnapshot);
      } catch {
        // The panel can be unmounted while a snapshot request is in flight.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 200);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return (
    <Each of={[state()]}>
      {() => {
        const current = state();
        if (!current) return <View class="w-full" />;
        const labels = current.labels;
        const action = (name: string, index = 0, value = "") => {
          if (name === "cycle-permission") {
            state.update((previous) => previous ? {
              ...previous,
              permissions: previous.permissions.map((item) => item.id === value
                ? { ...item, permission: item.permission === "ask" ? "allow" : item.permission === "allow" ? "deny" : "ask" }
                : item),
            } : previous);
          }
          props.api()?.agentAction(name, index, value);
        };
        return (
          <View class="w-full h-full min-w-0 flex-col" style={{ backgroundColor: color("panel") }}>
            <View
              class="w-full flex-row items-center border-b"
              style={{
                paddingHorizontal: metrics.gapLg,
                paddingVertical: metrics.gapSm + metrics.gapXs,
                gap: metrics.gap,
                borderBottomColor: color("line"),
              }}
            >
              <AppIcon name="sparkle" size={metrics.agentIconSize} tone="accent" />
              <AppText size="body" class="font-semibold flex-1" style={{ lineHeight: metrics.agentHeaderLineHeight }}>{labels.name}</AppText>
              <AppText size="meta" tone="muted">{labels.localOnly}</AppText>
            </View>
            <View class="w-full flex-1 min-h-0 p-3">
              <Scroll class="w-full h-full" contentStyle={{ flexDirection: "column", gap: metrics.agentSectionGap }}>
                <AppText size="secondary" tone="secondary">{labels.intro}</AppText>
                <AppButton tone="primary" onPress={() => action("propose-plan")}>
                  <AppText tone="inverse">{current.plan ? labels.replan : labels.plan}</AppText>
                </AppButton>
                {current.plan ? (
                  <PlanSection
                    snapshot={current}
                    onAction={action}
                  />
                ) : null}
                <PermissionSection snapshot={current} onAction={action} />
                <AuditSection snapshot={current} />
              </Scroll>
            </View>
          </View>
        );
      }}
    </Each>
  );
}

function PlanSection(props: {
  snapshot: AgentPanelSnapshot;
  onAction: (name: string, index?: number, value?: string) => void;
}) {
  const plan = props.snapshot.plan;
  if (!plan) return null;
  const permissionById = new Map(props.snapshot.permissions.map((entry) => [entry.id, entry.permission]));
  return (
    <View class="w-full flex-col" style={{ gap: metrics.gapSm }}>
      <AppText size="secondary" tone="secondary">{plan.summary}</AppText>
      {plan.steps.map((step, index) => (
        <PlanStep
          step={step}
          index={index}
          permission={permissionById.get(step.id) ?? step.permission}
          labels={props.snapshot.labels}
          onAction={props.onAction}
        />
      ))}
      <View class="w-full flex-row items-center" style={{ gap: metrics.gapSm }}>
        <MenuActionButton
          accessibilityLabel={props.snapshot.labels.addStep}
          items={props.snapshot.actions.map((entry) => ({ id: entry.id, label: entry.label }))}
          onSelect={(id) => props.onAction("add-step", 0, id)}
          style={{ height: metrics.buttonHeight, paddingHorizontal: metrics.gap }}
        >
          <AppText size="secondary">{props.snapshot.labels.addStep}</AppText>
        </MenuActionButton>
        <AppButton tone="primary" onPress={() => props.onAction("run-plan")}>
          <AppText tone="inverse">{props.snapshot.labels.approveRun}</AppText>
        </AppButton>
      </View>
    </View>
  );
}

function PlanStep(props: {
  step: AgentPanelStep;
  index: number;
  permission: "ask" | "allow" | "deny";
  labels: AgentPanelSnapshot["labels"];
  onAction: (name: string, index?: number, value?: string) => void;
}) {
  const denied = props.permission === "deny";
  return (
    <View class="w-full flex-row items-center" style={{ paddingVertical: metrics.agentStepVerticalPadding, gap: metrics.gapSm }}>
      <View class="rounded-full" style={{ width: metrics.agentStepDotSize, height: metrics.agentStepDotSize, backgroundColor: color(denied ? "danger" : "accent-2") }} />
      <AppText size="secondary" tone={denied ? "muted" : "primary"} class="flex-1 min-w-0" numberOfLines={1}>{props.step.label}</AppText>
      <AppButton
        tone="ghost"
        small
        accessibilityLabel={props.step.label}
        style={{ width: metrics.buttonSmallHeight, height: metrics.buttonSmallHeight, paddingHorizontal: 0 }}
        onPress={() => props.onAction("remove-step", props.index)}
      >
        <AppText size="secondary" tone="muted">−</AppText>
      </AppButton>
      <AppButton
        small
        disabled={denied}
        accessibilityLabel={denied ? props.labels.denied : props.labels.run}
        onPress={() => props.onAction("run-step", props.index)}
      >
        <AppText size="secondary">{denied ? props.labels.denied : props.labels.run}</AppText>
      </AppButton>
    </View>
  );
}

function PermissionSection(props: {
  snapshot: AgentPanelSnapshot;
  onAction: (name: string, index?: number, value?: string) => void;
}) {
  const permissionLabel = (permission: "ask" | "allow" | "deny") =>
    permission === "ask" ? props.snapshot.labels.ask : permission === "allow" ? props.snapshot.labels.allow : props.snapshot.labels.deny;
  return (
    <View class="w-full flex-col" style={{ gap: metrics.gapXs }}>
      <AppText size="secondary" tone="muted" class="font-semibold">{props.snapshot.labels.permissions}</AppText>
      {props.snapshot.permissions.map((entry) => (
        <View class="w-full flex-row items-center" style={{ height: metrics.agentPermissionsRowHeight, gap: metrics.gapSm }}>
          <AppText size="secondary" tone="secondary" class="flex-1 min-w-0">{entry.label}</AppText>
          <AppButton
            small
            accessibilityLabel={`${entry.label}: ${permissionLabel(entry.permission)}`}
            onPress={() => props.onAction("cycle-permission", 0, entry.id)}
          >
            <AppText size="secondary">{permissionLabel(entry.permission)}</AppText>
          </AppButton>
        </View>
      ))}
    </View>
  );
}

function AuditSection(props: { snapshot: AgentPanelSnapshot }) {
  return (
    <View class="w-full flex-col" style={{ gap: metrics.gapXs }}>
      <AppText size="secondary" tone="muted" class="font-semibold">{props.snapshot.labels.audit}</AppText>
      {props.snapshot.audit.length === 0 ? (
        <View class="w-full items-center" style={{ height: metrics.agentAuditEmptyHeight }}>
          <AppText size="secondary" tone="muted">{props.snapshot.labels.auditEmpty}</AppText>
        </View>
      ) : (
        props.snapshot.audit.map((entry) => (
          <View class="w-full flex-row items-center" style={{ paddingVertical: metrics.gapXs / 2, gap: metrics.gapSm }}>
            <View class="rounded-full" style={{ width: metrics.agentAuditDotSize, height: metrics.agentAuditDotSize, backgroundColor: color(entry.ok ? "ok" : "danger") }} />
            <AppText size="meta" tone="secondary">{entry.action}</AppText>
            <AppText size="secondary" tone="muted" numberOfLines={1} class="flex-1 min-w-0">{entry.detail}</AppText>
            <AppText size="meta" tone="muted">{entry.time}</AppText>
          </View>
        ))
      )}
    </View>
  );
}
