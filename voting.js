import { formatUnits, parseUnits } from "ethers";

export const ETH_ADDRESS = "0x0000000000000000000000000000000000000000";

export const DEX_ABI = [
  "function FEE_BPS() view returns (uint256)",
  "function getPoolId(address tokenA, address tokenB) pure returns (bytes32)",
  "function getReserves(address tokenA, address tokenB) view returns (uint256 reserveA, uint256 reserveB, uint256 totalLiquidity)",
  "function liquidityOf(bytes32 poolId, address provider) view returns (uint256)",
  "function createPool(address tokenA, address tokenB) returns (bytes32)",
  "function addLiquidity(address tokenA, address tokenB, uint256 amountA, uint256 amountB, uint256 minLiquidity, uint256 deadline) payable returns (uint256)",
  "function removeLiquidity(address tokenA, address tokenB, uint256 liquidity, uint256 minAmountA, uint256 minAmountB, uint256 deadline) returns (uint256 amountA, uint256 amountB)",
  "function swapExactInput(address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, uint256 deadline) payable returns (uint256)",
  "function quote(address tokenIn, address tokenOut, uint256 amountIn) view returns (uint256 amountOut, uint256 priceImpactBps)",
  "event PoolCreated(address indexed token0, address indexed token1, bytes32 indexed poolId)",
  "event LiquidityAdded(address indexed provider, address indexed token0, address indexed token1, uint256 amount0, uint256 amount1, uint256 liquidity)",
  "event LiquidityRemoved(address indexed provider, address indexed token0, address indexed token1, uint256 amount0, uint256 amount1, uint256 liquidity)",
  "event Swap(address indexed trader, address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut)"
];

export const TOKEN_ABI = [
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function owner() view returns (address)",
  "function mint(address to, uint256 amount)"
];

export const LIMIT_ORDER_ABI = [
  "function createOrder(address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, uint64 expiresAt) payable returns (uint256 orderId)",
  "function executeOrder(uint256 orderId) returns (uint256 amountOut)",
  "function cancelOrder(uint256 orderId)",
  "function getLatestOrders(uint256 limit) view returns (uint256[] ids, tuple(address owner, address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, uint64 expiresAt, uint8 status)[] orderPage)",
  "function orders(uint256 orderId) view returns (address owner, address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, uint64 expiresAt, uint8 status)",
  "event OrderCreated(uint256 indexed orderId, address indexed owner, address tokenIn, address tokenOut, uint256 amountIn, uint256 minAmountOut, uint64 expiresAt)",
  "event OrderExecuted(uint256 indexed orderId, address indexed executor, uint256 amountOut)",
  "event OrderCancelled(uint256 indexed orderId, address indexed owner)"
];

export const parseTokenAmount = (value, decimals) => parseUnits(value, decimals);

export function formatTokenAmount(value, decimals, precision = 5) {
  const amount = BigInt(value);
  const decimalCount = Number(decimals);
  if (!Number.isInteger(decimalCount) || decimalCount < 0) {
    throw new RangeError("Token decimals must be a non-negative integer.");
  }
  const requestedPrecision = Number.isFinite(precision) ? Math.trunc(precision) : 5;
  const displayPrecision = Math.min(Math.max(requestedPrecision, 0), decimalCount);
  const divisor = 10n ** BigInt(decimalCount - displayPrecision);
  const absoluteAmount = amount < 0n ? -amount : amount;
  const roundedAmount = (absoluteAmount + divisor / 2n) / divisor;
  const formatted = formatUnits(roundedAmount, displayPrecision)
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");
  return `${amount < 0n ? "-" : ""}${formatted}`;
}

export function formatExchangeRate(amountOut, decimalsOut, amountIn, decimalsIn, precision = 6) {
  const input = BigInt(amountIn);
  if (input <= 0n) return "0";
  const output = BigInt(amountOut);
  const outputDecimals = Number(decimalsOut);
  const inputDecimals = Number(decimalsIn);
  const ratePrecision = Number.isFinite(precision) ? Math.max(0, Math.trunc(precision)) : 6;
  const scaledRate = output * 10n ** BigInt(inputDecimals + ratePrecision) /
    (input * 10n ** BigInt(outputDecimals));
  return formatTokenAmount(scaledRate, ratePrecision, ratePrecision);
}

export function shortAddress(address) {
  return address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";
}
