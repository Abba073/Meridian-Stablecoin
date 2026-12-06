import { APP_NETWORK, isValidStellarAddress } from "@meridian/shared";
import {
  KNOWN_POOLS,
  fetchYieldHistory,
  type YieldSnapshot,
} from "@meridian/stellar-sdk-helpers";
import type { RouteResult } from "./types";

/**
 * Returns a time-series of yield snapshots for `rawPublicKey` across all
 * Meridian coordinator vaults registered in KNOWN_POOLS. Each snapshot records
 * the wallet's cumulative net-deposited principal at the moment of a deposit or
 * withdraw event, letting the frontend render a sparkline of the position's
 * growth over time.
 *
 * The endpoint is read-only and unauthenticated — it only reads public
 * on-chain event history, the same data anyone can query via the Soroban RPC
 * directly.
 */
export async function handleGetYieldSnapshots(
  rawPublicKey: unknown,
  rawVaultId?: unknown
): Promise<RouteResult> {
  const publicKey = typeof rawPublicKey === "string" ? rawPublicKey : undefined;

  if (!publicKey || !isValidStellarAddress(publicKey)) {
    return { status: 400, body: { error: "Invalid public key" } };
  }

  const pools =
    APP_NETWORK.network === "testnet"
      ? KNOWN_POOLS.testnet
      : KNOWN_POOLS.mainnet;

  // When a specific vault is requested, restrict to that one. Otherwise return
  // snapshots across all Meridian coordinator vaults that have a contractId.
  const vaultId =
    typeof rawVaultId === "string" && rawVaultId.length > 0
      ? rawVaultId
      : undefined;

  const targets = Object.values(pools).filter(
    (p): p is typeof p & { contractId: string } =>
      p.protocol === "meridian" &&
      Boolean(p.contractId) &&
      (vaultId === undefined || p.id === vaultId)
  );

  if (targets.length === 0) {
    return {
      status: 200,
      body: {
        publicKey,
        snapshots: [],
        updatedAt: new Date().toISOString(),
      },
    };
  }

  try {
    // Fetch snapshot history for each vault concurrently and merge the results
    // into a single time-ordered array the frontend can chart directly.
    const perVault = await Promise.all(
      targets.map(async (vault) => {
        const result = await fetchYieldHistory(
          APP_NETWORK.rpcUrl,
          vault.contractId,
          publicKey
        );
        return result.snapshots.map((s: YieldSnapshot) => ({
          ...s,
          vaultId: vault.id,
        }));
      })
    );

    const snapshots = perVault
      .flat()
      .sort(
        (
          a: YieldSnapshot & { vaultId: string },
          b: YieldSnapshot & { vaultId: string }
        ) => a.timestamp - b.timestamp
      );

    return {
      status: 200,
      body: {
        publicKey,
        snapshots,
        updatedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      status: 503,
      body: { error: "Failed to read yield history" },
      error: err,
    };
  }
}
