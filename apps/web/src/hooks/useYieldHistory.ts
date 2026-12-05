import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";

export interface YieldSnapshot {
  timestamp: number;
  ledger: number;
  value: number;
  principal: number;
  vaultId: string;
}

/**
 * Fetches the caller's on-chain deposit/withdraw event history for a vault
 * and returns it as a time-ordered array of position-value snapshots. Used by
 * YieldSparkline to render a small chart of the position's growth over time.
 *
 * Returns an empty array while loading or when no history exists — the
 * sparkline simply renders nothing in those cases rather than showing an error.
 * Re-fetches every 5 minutes; deposit/withdraw events are immutable on-chain
 * so a stale result is always correct, just possibly missing the most recent
 * transaction.
 */
export function useYieldHistory(
  publicKey: string | null,
  vaultId?: string
): { snapshots: YieldSnapshot[]; isLoading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ["yieldHistory", publicKey, vaultId ?? "all"],
    queryFn: () => api.getYieldSnapshots(publicKey!, vaultId),
    enabled: Boolean(publicKey),
    staleTime: 5 * 60_000,
    // On error return empty rather than surfacing it — the sparkline is a
    // non-critical enrichment and an RPC hiccup should not break the main UI.
    retry: 1,
  });

  return {
    snapshots: data?.snapshots ?? [],
    isLoading: isLoading && Boolean(publicKey),
  };
}
