# ORBIT — Decentralized Exchange

ORBIT is an educational DEX built with Solidity, Hardhat, React, Vite, and ethers v6. Standard swaps are wallet-signed through constant-product pools; optional limit orders escrow input assets in a separate cancellable contract. Users can also add or remove liquidity and inspect confirmed contract events.

> **Hardhat Local only.** This educational project is not audited, has no price oracle, and is not suitable for real funds. Mock USDC is not Circle USDC.

## Features

- MetaMask connection, account and chain change detection, network switch, and app-level disconnect.
- Direct peer-to-peer ETH, ORBT, and mock-USDC transfers to a wallet address; transfers are signed by the connected wallet and do not pass through the DEX pool.
- A public About page opens first; wallet-based sign-in gates access to DEX pages. Create account guides users to create/import a MetaMask wallet rather than creating a password account.
- ETH/ORBT and ETH/USDC pools; each pool tracks independent reserves and LP balances.
- Exact-input swaps with a 0.30% fee, on-chain quotes valid for 30 seconds, a final pre-submit requote, price-impact estimate, configurable slippage, estimated gas, and a 20-minute deadline.
- Buy and sell shortcuts for the supported ETH/token pairs, plus local on-chain limit orders that escrow input funds, enforce a minimum output and expiry, allow owner cancellation, and can be executed by any wallet when the condition is met.
- A simulated mock-USDC-to-PKR screen for bank, Easypaisa, and JazzCash destinations. The rate is user-entered; no tokens or money are sent.
- An owner-only faucet in Settings that mints 1,000 mock USDC on Hardhat Local.
- Liquidity deposits with estimated and minimum LP shares, proportional withdrawal previews, and on-chain minimum-output protection.
- Token balances and pool reserves read from the wallet and deployed contracts.
- Wallet activity read from `Swap`, `LiquidityAdded`, and `LiquidityRemoved` contract events, including pair/date/type filters, transaction details, pagination, and filtered CSV export.
- Portfolio analytics derived from the connected wallet's confirmed events, including transaction/swap counts, daily activity, per-token input volume, estimated fee portions, and liquidity changes.
- Market analytics derived from confirmed contract events, including date-range and token-pair filters, a live local-pool table with 1H/1D event-based rate changes, 24-hour token-denominated volume, current pool-implied rates, and automatic 15-second RPC sync. It also shows daily swaps and liquidity changes, estimated fee portions, average/maximum swap price impact, and timestamped historical reserve/rate charts. Historical charts use replayed events, not current reserves; no external prices, USD values, or FDV are claimed.
- The assignment-required `app.js`, `app.css`, `deploy.js`, and `voting.js` files are retained. `voting.js` contains browser-side DEX ABIs and amount/address helpers; the app has no voting feature.

## Architecture

```mermaid
flowchart LR
  UI[React UI: app.js] --> E[ethers v6]
  E --> W[MetaMask]
  W --> C[OrbitDEX.sol]
  W --> O[OrbitLimitOrderBook.sol]
  O --> C
  C --> T[OrbitToken.sol]
  C --> U[MockUSDC.sol]
  C --> B[Hardhat Local]
  B -->|contract state and events| E
```

The browser reads balances, reserves, quotes, and logs from the connected chain. Swap and liquidity actions are signed by MetaMask and are only reported as successful after their receipts confirm. There is no centralized transaction backend.

## AMM design

Each pool uses a constant-product formula, `x * y = k`. For an input amount `a`, reserves `Rin`/`Rout`, and a 0.30% fee:

```text
amountInWithFee = a * 9970
amountOut = amountInWithFee * Rout / (Rin * 10000 + amountInWithFee)
```

All contract calculations use integer arithmetic. ERC-20 decimal precision is respected by the frontend when parsing and displaying amounts; pool reserves remain in each token's smallest units. The initial ORBT supply is fixed at 1,000,000 tokens. `MockUSDC` uses 6 decimals and has owner-only minting for educational testing.

The DEX is a compact demonstration, not a Uniswap clone: it is not audited, has no flash swaps or router, does not route multi-hop trades, and supports only explicitly initialized pairs. The deployment script initializes ETH/ORBT and ETH/USDC and deploys a separate limit-order escrow contract. Orders lock their input funds until filled or cancelled; any account can execute when the on-chain quote meets the minimum output before expiry, and output is sent to the order owner. There is no background keeper or executor reward. There is no oracle or indexer, so the UI does not claim USD values. Event history is fetched from the deployment block in bounded 2,000-block ranges; very long histories can still take time or be limited by the local RPC.

## Requirements

- Node.js 18+
- MetaMask

## Run locally

1. Install packages:

   ```bash
   npm install
   ```

2. Start a local chain in terminal 1:

   ```bash
   npx hardhat node
   ```

3. Compile, test, and deploy to that node from terminal 2:

   ```bash
   npm test
   npm run deploy:local
   ```

   Deployment writes contract addresses and the event-history starting block to `deployment.json`.

4. Start the frontend:

   ```bash
   npm run dev
   ```

5. Open the Vite URL (usually `http://127.0.0.1:5173/`) and connect MetaMask. Switch to **Hardhat Local**, RPC `http://127.0.0.1:8545`, chain ID `31337`. For a demo, import an account printed by the local Hardhat node. Its development private keys are public and **must never be used on a public network or funded with real assets**.

The local node, deployed contracts, and frontend each need to be running. Restart/redeploy after restarting the local node because its state and contract addresses reset. The app and deployment scripts are configured for Hardhat Local only.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run compile` | Compile Solidity contracts |
| `npm test` | Run contract tests |
| `npm run build` | Build frontend assets |
| `npm run deploy:local` | Deploy to a running local Hardhat node |

## Project files

- `contracts/OrbitToken.sol` — fixed-supply ORBT ERC-20.
- `contracts/MockUSDC.sol` — 6-decimal educational mock stablecoin.
- `contracts/OrbitDEX.sol` — permissionless pair pools, AMM swaps, LP accounting, events, deadlines, slippage checks, SafeERC20, and reentrancy guard.
- `contracts/OrbitLimitOrderBook.sol` — local limit-order escrow, public condition checks/execution, expiry, and owner cancellation.
- `deploy.js` — deploys contracts and seeds both ETH pools.
- `services/dexService.js` — browser-side contract reads, bounded event queries, activity CSV generation, limit-order reads, and liquidity previews.
- `services/analyticsService.js` — wallet/protocol analytics, event-derived price impact, and historical pool state reconstruction.
- `services/tradeService.js` — exact limit-rate and simulated PKR amount calculations.
- `docs/ORBIT-DEX-Full-Report.md` and `public/ORBIT-DEX-Full-Report.docx` — detailed report source and Word document; no in-app download option is provided.
- `app.js`, `app.css`, `voting.js` — responsive app UI, styling, and required assignment helpers.
- `test/` — contract and escrow edge cases, reserve/LP invariants, arithmetic formatting, liquidity preview, CSV export, and analytics regression tests.

## Validation and known limitations

The included tests exercise contract deployment, token permissions/decimals, pair creation, swaps in both directions, reserves, fees, price impact, deadlines, slippage, LP deposits and withdrawals, escrowed order execution/cancellation/expiry, reserve and LP-share invariants, precise formatting, liquidity previews, CSV generation, and event analytics. This does not constitute an independent security audit. The DEX rejects fee-on-transfer token deposits; it does not support rebasing tokens. The UI only offers the two pairs deployed by the script. It is not for production or real funds.

