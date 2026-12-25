import { formatUnits } from "ethers";

export function calculatePoolExchangeRate(reserveEth, reserveToken, tokenDecimals = 18) {
  if (!reserveEth || !reserveToken) return null;
  const eth = Number(formatUnits(reserveEth, 18));
  const token = Number(formatUnits(reserveToken, tokenDecimals));
  return token > 0 ? eth > 0 ? token / eth : null : null;
}

export function calculateRateChangeBps() {
  return null;
}

export function calculateWalletAnalytics(activity = []) {
  const swaps = activity.filter((item) => item.type === "Swap");
  const liquidityAdded = activity.filter((item) => item.type === "LiquidityAdded");
  const liquidityRemoved = activity.filter((item) => item.type === "LiquidityRemoved");
  const days = {};
  activity.forEach((item) => {
    const date = item.timestamp ? new Date(item.timestamp * 1000).toISOString().slice(0, 10) : "Unknown";
    if (!days[date]) days[date] = { date, timestamp: item.timestamp ?? 0, swaps: 0, liquidityAdded: 0, liquidityRemoved: 0, volumeByToken: [] };
    if (item.type === "Swap") days[date].swaps += 1;
    if (item.type === "LiquidityAdded") days[date].liquidityAdded += 1;
    if (item.type === "LiquidityRemoved") days[date].liquidityRemoved += 1;
  });
  return {
    summary: {
      transactionCount: activity.length,
      swapCount: swaps.length,
      liquidityAddedCount: liquidityAdded.length,
      liquidityRemovedCount: liquidityRemoved.length,
      volumeByToken: [],
      feesByToken: []
    },
    days: Object.values(days).sort((a, b) => a.date.localeCompare(b.date))
  };
}

export function formatAnalyticsRate(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  return number >= 1000 ? number.toLocaleString(undefined, { maximumFractionDigits: 2 }) : number.toPrecision(6).replace(/\.?0+$/, "");
}

export function formatAnalyticsVolume(value, token) {
  return `${formatUnits(value ?? 0n, token?.decimals ?? 18)} ${token?.symbol ?? ""}`.trim();
}

export function getAnalyticsRangeStart(range) {
  if (range === "all") return 0;
  const now = Math.floor(Date.now() / 1000);
  const days = Number(range);
  return Number.isFinite(days) ? now - days * 86400 : 0;
}

export async function loadMarketAnalytics(_dex, _deploymentBlock, tokenConfigs = []) {
  return {
    pairs: tokenConfigs.map((token) => ({
      symbol: token.symbol,
      reserveEth: 0n,
      reserveToken: 0n,
      totalLiquidity: 0n,
      swapCount: 0,
      averagePriceImpactBps: null,
      maxPriceImpactBps: null,
      rateEvents: [],
      historicalRates: [],
      historicalReserves: [],
      volumeByToken: [],
      feesByToken: []
    })),
    events: [],
    days: [],
    daysByPair: {},
    summary: { liquidityProviderCount: 0, feeBps: 30n }
  };
}

export async function refreshMarketAnalytics(_dex, currentData) {
  return currentData;
}
