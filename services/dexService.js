import { Contract, formatUnits, parseUnits } from "ethers";
import dexArtifact from "../artifacts/contracts/OrbitDEX.sol/OrbitDEX.json";
import orderArtifact from "../artifacts/contracts/OrbitLimitOrderBook.sol/OrbitLimitOrderBook.json";
import tokenArtifact from "../artifacts/contracts/OrbitToken.sol/OrbitToken.json";
import mockUsdcArtifact from "../artifacts/contracts/MockUSDC.sol/MockUSDC.json";
import deployment from "../deployment.json";
import { ETH_ADDRESS } from "../voting.js";

export function createDexContract(address, runner) {
  return new Contract(address, dexArtifact.abi, runner);
}

export function createLimitOrderContract(address, runner) {
  return new Contract(address, orderArtifact.abi, runner);
}

export function createTokenContract(address, runner) {
  const artifact = deployment.usdcAddress &&
    address?.toLowerCase() === deployment.usdcAddress.toLowerCase()
    ? mockUsdcArtifact
    : tokenArtifact;
  return new Contract(address, artifact.abi, runner);
}

export async function readWalletAssets(provider, account, tokenConfigs = []) {
  const assets = { ETH: await provider.getBalance(account) };
  await Promise.all(tokenConfigs.map(async (token) => {
    if (!token.address || token.address.toLowerCase() === ETH_ADDRESS.toLowerCase()) return;
    const contract = createTokenContract(token.address, provider);
    assets[token.symbol] = await contract.balanceOf(account);
  }));
  return assets;
}

export async function readPool(dex, tokenAddress) {
  try {
    const reserves = await dex.getReserves(ETH_ADDRESS, tokenAddress);
    return {
      reserveEth: reserves.reserveA,
      reserveToken: reserves.reserveB,
      totalLiquidity: reserves.totalLiquidity
    };
  } catch {
    return { reserveEth: 0n, reserveToken: 0n, totalLiquidity: 0n };
  }
}

export async function readLimitOrders(orderBook) {
  if (!orderBook) return [];
  try {
    const [ids, orders] = await orderBook.getLatestOrders(50);
    return ids.map((id, index) => ({ id, ...orders[index], status: Number(orders[index].status) }));
  } catch {
    return [];
  }
}

export async function readActivity(dex, account, fromBlock = 0) {
  if (!dex || !account) return [];

  const provider = dex.runner?.provider ?? dex.provider;
  if (!provider) return [];

  const latest = await provider.getBlockNumber();
  const start = Math.max(0, Number(fromBlock) || 0);
  const wallet = account.toLowerCase();
  const chunkSize = 2_000;
  const events = [];
  const blockTimes = new Map();

  const getTimestamp = async (blockNumber) => {
    if (blockTimes.has(blockNumber)) return blockTimes.get(blockNumber);
    const block = await provider.getBlock(blockNumber);
    const timestamp = block ? Number(block.timestamp) : 0;
    blockTimes.set(blockNumber, timestamp);
    return timestamp;
  };

  for (let chunkStart = start; chunkStart <= latest; chunkStart += chunkSize) {
    const chunkEnd = Math.min(latest, chunkStart + chunkSize - 1);
    const [swaps, additions, removals] = await Promise.all([
      dex.queryFilter(dex.filters.Swap(), chunkStart, chunkEnd),
      dex.queryFilter(dex.filters.LiquidityAdded(), chunkStart, chunkEnd),
      dex.queryFilter(dex.filters.LiquidityRemoved(), chunkStart, chunkEnd)
    ]);

    for (const event of swaps) {
      const [trader, tokenIn, tokenOut, amountIn, amountOut] = event.args;
      if (trader.toLowerCase() !== wallet) continue;
      events.push({
        type: "Swap",
        wallet: trader,
        tokenInAddress: tokenIn,
        tokenOutAddress: tokenOut,
        amountIn,
        amountOut,
        hash: event.transactionHash,
        blockNumber: event.blockNumber,
        logIndex: event.index,
        timestamp: await getTimestamp(event.blockNumber)
      });
    }

    for (const event of additions) {
      const [providerAddress, token0, token1, amount0, amount1, liquidity] = event.args;
      if (providerAddress.toLowerCase() !== wallet) continue;
      events.push({
        type: "Liquidity added",
        wallet: providerAddress,
        token0,
        token1,
        amount0,
        amount1,
        liquidity,
        hash: event.transactionHash,
        blockNumber: event.blockNumber,
        logIndex: event.index,
        timestamp: await getTimestamp(event.blockNumber)
      });
    }

    for (const event of removals) {
      const [providerAddress, token0, token1, amount0, amount1, liquidity] = event.args;
      if (providerAddress.toLowerCase() !== wallet) continue;
      events.push({
        type: "Liquidity removed",
        wallet: providerAddress,
        token0,
        token1,
        amount0,
        amount1,
        liquidity,
        hash: event.transactionHash,
        blockNumber: event.blockNumber,
        logIndex: event.index,
        timestamp: await getTimestamp(event.blockNumber)
      });
    }
  }

  return events.sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex);
}

export function estimateLiquidityMinted(ethAmount, tokenAmount, pool) {
  if (!pool?.totalLiquidity) return 0n;
  const ethReserve = pool.reserveEth ?? 0n;
  const tokenReserve = pool.reserveToken ?? 0n;
  if (!ethReserve || !tokenReserve) return 0n;
  const a = ethAmount * pool.totalLiquidity / ethReserve;
  const b = tokenAmount * pool.totalLiquidity / tokenReserve;
  return a < b ? a : b;
}

export function estimateLiquidityWithdrawal(lpAmount, pool) {
  if (!pool?.totalLiquidity) return { ethAmount: 0n, tokenAmount: 0n };
  return {
    ethAmount: lpAmount * (pool.reserveEth ?? 0n) / pool.totalLiquidity,
    tokenAmount: lpAmount * (pool.reserveToken ?? 0n) / pool.totalLiquidity
  };
}

export function buildActivityCsv(activity = []) {
  const header = "type,timestamp,hash";
  return [header, ...activity.map((item) => `${item.type ?? ""},${item.timestamp ?? ""},${item.hash ?? ""}`)].join("\n");
}

export function formatActivityAmount(value, address, tokenConfigs = []) {
  const token = tokenConfigs.find((item) => item.address?.toLowerCase() === address?.toLowerCase());
  return `${formatUnits(value ?? 0n, token?.decimals ?? 18)} ${token?.symbol ?? ""}`.trim();
}
