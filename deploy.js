import hardhat from "hardhat";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { ethers, network } = hardhat;
const root = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  if (network.name !== "localhost") {
    throw new Error("Deploy only to the running Hardhat Local node with npm run deploy:local.");
  }
  const [deployer] = await ethers.getSigners();
  const networkInfo = await ethers.provider.getNetwork();
  if (networkInfo.chainId !== 31337n) {
    throw new Error(`Expected Hardhat Local chain 31337, received ${networkInfo.chainId}.`);
  }
  const deploymentBlock = (await ethers.provider.getBlockNumber()) + 1;
  console.log(`Deploying ORBIT with ${deployer.address} on ${network.name}...`);

  const orbitToken = await (await ethers.getContractFactory("OrbitToken")).deploy();
  await orbitToken.waitForDeployment();

  const mockUSDC = await (await ethers.getContractFactory("MockUSDC")).deploy();
  await mockUSDC.waitForDeployment();

  const dex = await (await ethers.getContractFactory("OrbitDEX")).deploy();
  await dex.waitForDeployment();

  const orbitAddress = await orbitToken.getAddress();
  const usdcAddress = await mockUSDC.getAddress();
  const dexAddress = await dex.getAddress();
  const orderBook = await (await ethers.getContractFactory("OrbitLimitOrderBook")).deploy(dexAddress);
  await orderBook.waitForDeployment();
  const limitOrderAddress = await orderBook.getAddress();
  const pools = [
    { key: "ETH_ORBT", tokenAddress: orbitAddress, ethAmount: "10", tokenAmount: "100000", decimals: 18 },
    { key: "ETH_USDC", tokenAddress: usdcAddress, ethAmount: "10", tokenAmount: "20000", decimals: 6 }
  ];

  for (const pool of pools) {
    await (await dex.createPool(ethers.ZeroAddress, pool.tokenAddress)).wait();
    const token = pool.key === "ETH_ORBT" ? orbitToken : mockUSDC;
    const tokenAmount = ethers.parseUnits(pool.tokenAmount, pool.decimals);
    await (await token.approve(dexAddress, tokenAmount)).wait();
    await (await dex.addLiquidity(
      ethers.ZeroAddress,
      pool.tokenAddress,
      ethers.parseEther(pool.ethAmount),
      tokenAmount,
      1,
      BigInt(Math.floor(Date.now() / 1000) + 3600),
      { value: ethers.parseEther(pool.ethAmount) }
    )).wait();
    console.log(`Seeded ${pool.key}: ${pool.ethAmount} ETH / ${pool.tokenAmount} ${pool.key.slice(4)}`);
  }

  const deployment = {
    chainId: Number(networkInfo.chainId),
    networkName: "Hardhat Local",
    deploymentBlock,
    dexAddress,
    limitOrderAddress,
    orbitAddress,
    tokenAddress: orbitAddress,
    usdcAddress,
    explorerUrl: "",
    pools: {
      ETH_ORBT: { tokenAddress: orbitAddress, tokenSymbol: "ORBT", tokenDecimals: 18 },
      ETH_USDC: { tokenAddress: usdcAddress, tokenSymbol: "USDC", tokenDecimals: 6 }
    }
  };
  fs.writeFileSync(path.join(root, "deployment.json"), `${JSON.stringify(deployment, null, 2)}\n`);
  console.log("Deployment saved to deployment.json");
  console.log(JSON.stringify(deployment, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
