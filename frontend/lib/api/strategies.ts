import { del, get, patch, post } from "./client"
import type { MarketingStrategy, MarketingStrategyInput, StrategySummary } from "@/lib/types"

type One = { data: { strategy: MarketingStrategy } }

export const strategiesApi = {
  list: () => get<{ data: { strategies: StrategySummary[] } }>("/strategies").then((r) => r.data.strategies),
  get: (id: string) => get<One>(`/strategies/${id}`).then((r) => r.data.strategy),
  create: (input: MarketingStrategyInput) => post<One>("/strategies", input).then((r) => r.data.strategy),
  /** Writes the next weeks of the day by day plan, or the last ones again */
  planWeeks: (id: string, options: { note?: string; redo?: boolean }) =>
    post<One>(`/strategies/${id}/plan`, options).then((r) => r.data.strategy),
  setDone: (id: string, key: string, isDone: boolean) =>
    patch<{ data: { done: string[] } }>(`/strategies/${id}/done`, { key, isDone }).then((r) => r.data.done),
  remove: (id: string) => del(`/strategies/${id}`),
}
