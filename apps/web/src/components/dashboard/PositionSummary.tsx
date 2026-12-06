import { useTranslation } from "react-i18next";
import type { ApiPosition } from "../../lib/api";
import { formatUsd } from "../../lib/format";
import { useYieldHistory } from "../../hooks/useYieldHistory";
import { YieldSparkline } from "./YieldSparkline";
import { useWalletStore } from "../../store/wallet";

interface PositionSummaryProps {
  position: ApiPosition;
}

export function PositionSummary({ position }: PositionSummaryProps) {
  const { t, i18n } = useTranslation();
  const { publicKey } = useWalletStore();
  const { snapshots } = useYieldHistory(publicKey, position.vaultId);

  return (
    <div className="mx-7 my-5 rounded-xl border border-gray-800 bg-gray-900/50 px-4 py-3.5">
      {/* Top row: position value + earned */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-gray-500 mb-1">
            {t("vaultPanel.yourPosition")}
          </p>
          <p className="text-base font-bold text-white">
            {formatUsd(position.deposited, i18n.language)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-gray-500 mb-1">{t("vaultPanel.earned")}</p>
          <p className="text-base font-bold text-emerald-400">
            +{formatUsd(position.earned, i18n.language)}
          </p>
        </div>
      </div>

      {/* Sparkline row: shown only when at least two on-chain snapshots exist */}
      {snapshots.length >= 2 && (
        <div className="mt-3 pt-3 border-t border-gray-800/60">
          <p className="text-xs text-gray-500 mb-1.5">
            {t("vaultPanel.yieldHistory")}
          </p>
          <YieldSparkline
            snapshots={snapshots}
            width={280}
            height={36}
            className="w-full"
          />
        </div>
      )}
    </div>
  );
}
