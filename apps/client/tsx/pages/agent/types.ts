export interface AgentPanelLabels {
  name: string;
  localOnly: string;
  intro: string;
  plan: string;
  replan: string;
  denied: string;
  run: string;
  addStep: string;
  approveRun: string;
  permissions: string;
  audit: string;
  auditEmpty: string;
  ask: string;
  allow: string;
  deny: string;
}

export interface AgentPanelAction {
  id: string;
  label: string;
}

export interface AgentPanelStep {
  id: string;
  label: string;
  permission: "ask" | "allow" | "deny";
}

export interface AgentAuditEntry {
  action: string;
  ok: boolean;
  detail: string;
  time: string;
}

export interface AgentPanelSnapshot {
  plan: { summary: string; steps: AgentPanelStep[] } | null;
  actions: AgentPanelAction[];
  permissions: Array<AgentPanelAction & { permission: "ask" | "allow" | "deny" }>;
  audit: AgentAuditEntry[];
  labels: AgentPanelLabels;
}
