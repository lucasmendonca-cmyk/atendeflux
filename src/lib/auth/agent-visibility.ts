/** accounts.agent_visibility (migration 075). */
export const AGENT_VISIBILITY = ["own", "own_unassigned", "all"] as const;

export type AgentVisibility = (typeof AGENT_VISIBILITY)[number];

export function isAgentVisibility(v: unknown): v is AgentVisibility {
  return typeof v === "string" && (AGENT_VISIBILITY as readonly string[]).includes(v);
}
