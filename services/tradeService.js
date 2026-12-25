import { formatUnits, parseUnits } from "ethers";

export const LIMIT_RATE_DECIMALS = 8;
export const PKR_DECIMALS = 2;
export const USDC_DECIMALS = 6;

export function parseLimitRate(value) {
  try { return parseUnits(String(value || "0"), LIMIT_RATE_DECIMALS); } catch { return null; }
}

export function parsePkrRate(value) {
  try { return parseUnits(String(value || "0"), PKR_DECIMALS); } catch { return null; }
}

export function minimumOutputForRate(amountIn, rate, outputDecimals = 18) {
  if (amountIn === null || rate === null) return null;
  try {
    return amountIn * rate / (10n ** BigInt(LIMIT_RATE_DECIMALS));
  } catch {
    return null;
  }
}

export function estimatePkrPayout(usdcAmount, pkrRate) {
  if (usdcAmount === null || pkrRate === null) return null;
  try {
    return usdcAmount * pkrRate / (10n ** BigInt(USDC_DECIMALS));
  } catch {
    return null;
  }
}

export function getExchangeRateScaled(amountOut, outputDecimals, amountIn, inputDecimals) {
  if (!amountOut || !amountIn) return 0n;
  return amountOut * (10n ** BigInt(inputDecimals)) / amountIn * (10n ** BigInt(LIMIT_RATE_DECIMALS)) / (10n ** BigInt(outputDecimals));
}
