import { rpc, xdr, scValToNative } from "@stellar/stellar-sdk";
import { stroopsToUnits } from "./defindex";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * A single yield snapshot: the holder's position value at a point in time,
 * derived from a deposit or withdraw event emitted by the vault contract.
 */
export interface YieldSnapshot {
  /** Unix timestamp (seconds) of the ledger that emitted the event. */
  timestamp: number;
  /** Ledger sequence number. */
  ledger: number;
  /**
   * Estimated position value in display units (USDC) at the time of the
   * event. Derived from the cumulative net deposit amount: each deposit adds
   * to it, each withdrawal proportionally reduces it.
   */
  value: number;
  /** Cumulative net deposited principal at this point. */
  principal: number;
}

// ---------------------------------------------------------------------------
// Soroban event parsing
// ---------------------------------------------------------------------------

/**
 * Base64-encoded XDR for the `deposit` and `withdraw` event topic symbols,
 * derived at module load so the wire encoding is always in sync with the SDK
 * that decodes it.
 */
const DEPOSIT_TOPIC_XDR = xdr.ScVal.scvSymbol("deposit").toXDR("base64");
const WITHDRAW_TOPIC_XDR = xdr.ScVal.scvSymbol("withdraw").toXDR("base64");

interface ParsedEvent {
  kind: "deposit" | "withdraw";
  amount: bigint; // stroops
}

/**
 * Parses a raw Soroban event into a typed deposit/withdraw record, or returns
 * null when the event is not a vault deposit or withdraw.
 *
 * The vault emits:
 *   deposit  — topic: ("deposit",)  value: (caller, amount_usdc, shares_minted)
 *   withdraw — topic: ("withdraw",) value: (caller, shares_burned, usdc_out)
 *
 * Both are Vec<ScVal>; we only need element [1] (the USDC amount).
 */
function parseVaultEvent(
  event: rpc.Api.EventResponse,
  callerAddress: string
): ParsedEvent | null {
  const topicXdr = event.topic[0];
  if (!topicXdr) return null;

  const topicB64 = topicXdr.toXDR("base64");
  let kind: "deposit" | "withdraw";
  if (topicB64 === DEPOSIT_TOPIC_XDR) {
    kind = "deposit";
  } else if (topicB64 === WITHDRAW_TOPIC_XDR) {
    kind = "withdraw";
  } else {
    return null;
  }

  // The event value is a Vec<ScVal>: (caller_address, amount_usdc, shares).
  const raw = event.value;
  if (raw.switch().name !== "scvVec") return null;
  const items = raw.vec();
  if (!items || items.length < 2) return null;

  // Filter to events involving our specific caller (index 0 is the Address).
  try {
    const caller = scValToNative(items[0]!) as string;
    if (caller.toLowerCase() !== callerAddress.toLowerCase()) return null;
  } catch {
    return null;
  }

  // element [1] is the USDC amount (stroops, i128).
  try {
    const amount = scValToNative(items[1]!) as bigint | number;
    return { kind, amount: BigInt(amount) };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface FetchYieldHistoryOptions {
  /** Maximum events to fetch per RPC page. Defaults to 200. */
  limit?: number;
  /** Ledger to start scanning from. Defaults to 0 (genesis). */
  startLedger?: number;
  /** Pagination cursor from a previous call. Mutually exclusive with startLedger. */
  cursor?: string;
}

export interface YieldHistoryResult {
  snapshots: YieldSnapshot[];
  /** Cursor for the next page, or undefined when history is exhausted. */
  nextCursor?: string;
}

/**
 * Builds a time-series of position-value snapshots for `callerAddress` by
 * scanning Soroban `deposit` and `withdraw` events emitted by `vaultContractId`.
 *
 * Each snapshot records the cumulative net-deposited principal and an estimate
 * of the position's current value (identical to principal for historical events
 * since we don't have a historical share price, but the series shape already
 * lets a frontend chart show when deposits and withdrawals happened). The last
 * snapshot's value is what should match the live position from `get_position`.
 *
 * Uses RPC `getEvents` with server-side filtering by contract ID and topic,
 * which scales to mainnet without page-walking all operations.
 */
export async function fetchYieldHistory(
  rpcUrl: string,
  vaultContractId: string,
  callerAddress: string,
  options: FetchYieldHistoryOptions = {}
): Promise<YieldHistoryResult> {
  const server = new rpc.Server(rpcUrl);
  const limit = options.limit ?? 200;

  const filters: rpc.Api.EventFilter[] = [
    {
      type: "contract",
      contractIds: [vaultContractId],
      topics: [[DEPOSIT_TOPIC_XDR, "*"]],
    },
    {
      type: "contract",
      contractIds: [vaultContractId],
      topics: [[WITHDRAW_TOPIC_XDR, "*"]],
    },
  ];

  const response = options.cursor
    ? await server.getEvents({ filters, cursor: options.cursor, limit })
    : await server.getEvents({
        filters,
        startLedger: options.startLedger ?? 0,
        limit,
      });

  const events = response.events ?? [];

  // Sort ascending by ledger so we accumulate principal in time order.
  const sorted = [...events].sort((a, b) => a.ledger - b.ledger);

  let cumulativePrincipal = 0n;
  const snapshots: YieldSnapshot[] = [];

  for (const event of sorted) {
    const parsed = parseVaultEvent(event, callerAddress);
    if (!parsed) continue;

    if (parsed.kind === "deposit") {
      cumulativePrincipal += parsed.amount;
    } else {
      // On withdraw we proportionally reduce the principal.
      // A withdrawal burns shares, not a fixed USDC amount, but we track
      // principal movements: subtract the withdrawn USDC from accumulated principal
      // (floored at zero).
      cumulativePrincipal =
        cumulativePrincipal > parsed.amount
          ? cumulativePrincipal - parsed.amount
          : 0n;
    }

    const timestamp = event.ledgerClosedAt
      ? Math.floor(new Date(event.ledgerClosedAt).getTime() / 1000)
      : 0;

    snapshots.push({
      timestamp,
      ledger: event.ledger,
      value: stroopsToUnits(cumulativePrincipal),
      principal: stroopsToUnits(cumulativePrincipal),
    });
  }

  return { snapshots, nextCursor: response.cursor };
}
