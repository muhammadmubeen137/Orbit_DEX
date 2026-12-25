# ORBIT DEX Project Report

## Executive summary

ORBIT is a local-network educational decentralized exchange built with Solidity, Hardhat, React, Vite, and ethers v6. Users connect MetaMask to Hardhat Local, trade ETH against ORBT or mock USDC, provide or withdraw liquidity, and inspect transaction activity and event-derived analytics.

The interface communicates with contracts directly through the connected wallet and local JSON-RPC endpoint. There is no custodial backend, price oracle, hosted indexer, or USD valuation. The project is for development and demonstration only; it is not audited and must not be used with real funds.

## Project scope

- Supported network: Hardhat Local, chain ID `31337`.
- Markets: ETH/ORBT and ETH/USDC.
- ORBT is a fixed-supply demonstration token.
- USDC is an owner-mintable six-decimal mock token and is not issued by Circle.
- Swaps use a constant-product pool and a 0.30% fee.
- Pool ownership is tracked internally as LP balances in the DEX contract; LP shares are not transferable ERC-20 tokens.
- The frontend reports native token amounts only. It does not infer a dollar price or portfolio value.

## Architecture

1. The React interface in `app.js` connects to MetaMask through ethers v6.
2. `deployment.json` supplies the local contract addresses and event-history starting block.
3. `services/dexService.js` provides contract reads, liquidity calculations, and bounded event queries.
4. `services/tradeService.js` provides exact limit-rate and simulated PKR calculations.
5. `services/analyticsService.js` reconstructs pair statistics from confirmed events and reads current reserves from the contracts.
6. `OrbitDEX.sol` executes swaps and liquidity changes; `OrbitLimitOrderBook.sol` escrows and executes conditional limit orders; `OrbitToken.sol` and `MockUSDC.sol` provide the demo assets.

The browser reads balances, reserves, quotes, fees, and events from the local network. MetaMask signs state-changing transactions. The interface only reports a transaction as successful after its receipt confirms.


## Smart-contract behavior

### ORBIT DEX

Each initialized pair has independent reserves and LP accounting. The swap quote applies the 30-basis-point fee using integer arithmetic:

```text
amountInWithFee = amountIn * 9970
amountOut = amountInWithFee * reserveOut
            / (reserveIn * 10000 + amountInWithFee)
```

The contract checks deadlines, minimum output, positive inputs, pool existence, and adequate liquidity. A swap that rounds down to zero output reverts. ERC-20 transfers use OpenZeppelin `SafeERC20`; deposits reject tokens whose transfer amount differs from the requested amount. State-changing entry points use a reentrancy guard.

Liquidity deposits mint shares using the square root of the deposited reserve product for an empty pool, or the smaller proportional contribution for an existing pool. Withdrawals return each reserve in proportion to the LP shares burned. The interface previews these integer-rounded amounts and submits a minimum-share threshold based on the configured slippage.

### Demo tokens and seeded pools

`OrbitToken.sol` deploys a fixed supply of one million ORBT. `MockUSDC.sol` uses six decimals and owner-only minting for testing. The local deployment script creates and seeds:

| Pair | Initial ETH | Initial token amount |
| --- | ---: | ---: |
| ETH / ORBT | 10 | 100,000 ORBT |
| ETH / mock USDC | 10 | 20,000 mock USDC |

These are sample values, not oracle-backed prices or USD guarantees.

## Application features

### Wallet and network

The application targets chain ID `31337`. It detects account and chain changes, supports switching to the local network, and shows explicit guidance when the wallet is disconnected or the local RPC is unavailable. Development accounts and keys printed by Hardhat are public test credentials and must never be used on public networks.

### Swaps

Users select an input asset and amount, receive an on-chain quote valid for 30 seconds, and review the estimated exchange rate, pool fee, minimum output, slippage tolerance, price impact, and estimated network fee before submission. The app requotes immediately before submitting and asks the user to review again if the pool changed. ETH MAX reserves a gas allowance rather than using the entire wallet balance. Token swaps request ERC-20 approval when needed. Confirmation, rejection, insufficient funds/liquidity, expired quote, and common RPC nonce errors are surfaced in the interface.

Buy and sell controls preset direction for the supported ETH/token pools. Limit orders are stored on-chain in a separate escrow contract. Creating an order transfers its exact input amount to that contract; token orders require an exact allowance. Each order has a fixed minimum output and an expiry no more than 30 days away. The contract checks the current DEX quote inside the execution transaction, so an off-chain check cannot bypass the condition. Any account can execute a qualifying order and output is delivered to its owner. The owner can cancel an open order at any time and recover the escrowed input. There is no automatic background keeper or execution reward. The contract is local-demo-only, unaudited, and should not be used with real funds.

The USDC-to-PKR screen is a simulation. It uses mock USDC, a rate entered by the user, and a destination label for bank, Easypaisa, or JazzCash. It does not transfer tokens, send a payout, contact a payment provider, or store the destination.

### Liquidity and portfolio

The liquidity view calculates the paired deposit amount from the current reserve ratio and previews estimated LP shares and ownership after deposit. The minimum LP amount is protected by the configured slippage tolerance. Withdrawal previews show estimated ETH and token amounts for the selected share percentage; the contract enforces minimum outputs. The portfolio lists wallet token balances, LP share balances, pool ownership, and estimated native-token withdrawals.

### Activity and analytics

Wallet activity reads `Swap`, `LiquidityAdded`, and `LiquidityRemoved` events and provides type, pair, and date filters, search, pagination, transaction details, and filtered CSV export. CSV values are token-denominated and formula-like text cells are escaped. Portfolio analytics use the connected wallet's events to show confirmed transaction and swap counts, liquidity additions and withdrawals, per-input-token volume and estimated fee portions, and daily swap, volume, and liquidity activity.

Market analytics aggregate protocol events for swap counts, liquidity changes, per-input-token volume, estimated retained fee portions, and average/maximum swap price impact. Date-range and pair filters apply to the historical daily charts and pool panels. A live local-pool table shows the current pool-implied rate, timestamped 1H/1D rate changes, 24-hour input volume in native token units, swap counts, and a recent rate sparkline. It polls the local RPC every 15 seconds and fetches only events after its last indexed block, plus current pool state. There are no external market listings, USD prices, or FDV values.

Each pool also shows its current reserves, LP shares, and reserve-implied exchange rate. Historical views chart the ETH/token exchange rate, ETH and token reserves, daily input volume, daily swaps, and liquidity events. Historical reserve and rate values are reconstructed from chronologically replayed, timestamped contract events; current reserves are never presented as historical observations. Price impact is estimated by comparing each swap's actual output with the pre-swap reserve-ratio spot output.

Event reads are split into 2,000-block ranges and event timestamps are loaded in batches. This avoids unbounded single log queries, but a long history can still require many RPC requests. Local-chain restarts reset chain state; redeploying updates the deployment addresses and begins a new history. Analytics never substitutes a current reserve for missing historical data.

Fee figures in analytics are estimates derived from the configured fee basis points and event input amounts. They are not an independent accounting ledger or a separately collected treasury amount. No volume or fee figures are mixed across tokens, and the application does not invent USD valuations.

## Running and validating locally

1. Install dependencies with `npm install`.
2. Start the node with `npx hardhat node`.
3. In a second terminal, run `npm test` and `npm run deploy:local`.
4. Start the frontend with `npm run dev`.
5. Connect MetaMask to Hardhat Local at `http://127.0.0.1:8545`, chain ID `31337`.

Run `npm run build` to create the production frontend bundle. Contract and service tests cover token behavior, pool creation, swaps, slippage, deadlines, liquidity math, limit-order escrow and expiry, reserve/LP-share invariants, amount formatting, CSV export, and analytics aggregation.

Settings includes an owner-only local faucet that mints 1,000 Mock USDC per request through the token's existing `onlyOwner` function. It is shown as a local test utility, not as real USDC distribution.

## Limitations and safety

- This code has not received an independent security audit.
- It is a local educational demo, not production software and not suitable for real funds.
- There is no oracle, USD valuation, indexer, multi-hop router, or flash-swap support.
- Only the two seeded pairs are offered by the interface.
- LP balances are internal and cannot be transferred.
- Fee-on-transfer and rebasing tokens are unsupported.
- RPC availability and historical data limits can affect reads and charts.
- Do not use Hardhat development keys or local test assets on a public network.

