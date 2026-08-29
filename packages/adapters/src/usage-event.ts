import type { AgentRuntimeEvent } from "@rakazo/adapter-kit";

/**
 * The shape pi-ai reports on `message.usage`. Cache counts and the computed
 * cost are always present upstream, but stay optional here so a provider that
 * omits them degrades to zero instead of throwing.
 */
export type ProviderUsage = {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  cost?: { total?: number };
};

export type UsageEvent = Extract<AgentRuntimeEvent, { type: "usage" }>;

/**
 * Build the runtime usage event from a provider usage report.
 *
 * `input` already excludes cached tokens (pi-ai subtracts `cachedContentTokenCount`),
 * so cache reads must be carried separately or the cheap tokens vanish from billing.
 */
export function usageEventFrom(usage: ProviderUsage, provider: string, model: string): UsageEvent {
  return {
    type: "usage",
    inputTokens: usage.input ?? 0,
    outputTokens: usage.output ?? 0,
    cacheReadTokens: usage.cacheRead ?? 0,
    cacheWriteTokens: usage.cacheWrite ?? 0,
    costUsd: usage.cost?.total ?? 0,
    provider,
    model,
  };
}
