import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { motion } from "framer-motion";
import {
  BrowserProvider,
  MaxUint256,
  formatEther,
  formatUnits,
  parseEther,
  parseUnits
} from "ethers";
import {
  Activity,
  ArrowDown,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  ExternalLink,
  LayoutDashboard,
  LoaderCircle,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  UserRoundPlus,
  Wallet,
  X
} from "lucide-react";
import deployment from "./deployment.json";
import {
  ETH_ADDRESS,
  formatExchangeRate,
  formatTokenAmount,
  parseTokenAmount,
  shortAddress
} from "./voting.js";
import {
  createDexContract,
  createLimitOrderContract,
  createTokenContract,
  estimateLiquidityMinted,
  estimateLiquidityWithdrawal,
  buildActivityCsv,
  formatActivityAmount,
  readActivity,
  readLimitOrders,
  readPool,
  readWalletAssets
} from "./services/dexService.js";
import {
  calculatePoolExchangeRate,
  calculateRateChangeBps,
  calculateWalletAnalytics,
  formatAnalyticsRate,
  formatAnalyticsVolume,
  getAnalyticsRangeStart,
  loadMarketAnalytics,
  refreshMarketAnalytics
} from "./services/analyticsService.js";
import {
  estimatePkrPayout,
  getExchangeRateScaled,
  LIMIT_RATE_DECIMALS,
  minimumOutputForRate,
  parseLimitRate,
  parsePkrRate,
  PKR_DECIMALS,
  USDC_DECIMALS
} from "./services/tradeService.js";
import "./app.css";
import { AnimatedNumber, PageTransition, Reveal, Ripple, Skeleton, TxStatusBanner } from "./motion/components.jsx";
import { modalPop } from "./motion/variants.js";

const SLIPPAGE_DEFAULT = "0.5";
const TRANSACTION_DEADLINE_SECONDS = 20 * 60;
const QUOTE_VALIDITY_MS = 30_000;
const ETH_TOKEN_CONFIG = { symbol: "ETH", address: ETH_ADDRESS, decimals: 18, name: "Ether" };
function getTransactionErrorMessage(error) {
  const candidates = [
    error?.info?.error?.data?.message,
    error?.info?.error?.message,
    error?.error?.data?.message,
    error?.error?.message,
    error?.data?.message,
    error?.reason,
    error?.shortMessage,
    error?.message
  ];
  const details = candidates.filter((message) => typeof message === "string").join(" ").toLowerCase();
  if (/nonce too (high|low)|expected nonce.*got/.test(details)) {
    return "MetaMask's transaction nonce is out of sync with Hardhat Local. Reset this account's activity data in MetaMask, reconnect, and try again.";
  }
  if (/insufficient funds|intrinsic transaction cost/.test(details)) {
    return "Not enough ETH to cover the transaction amount and network fee.";
  }
  if (/insufficient liquidity|pool not found|quote unavailable/.test(details)) {
    return "This pool has insufficient liquidity or is unavailable. Check the selected pair and current reserves.";
  }
  if (/slippage exceeded|minimum output|target not reached/.test(details)) {
    return "The pool price moved past this order's minimum output. Refresh the quote or wait for the limit target.";
  }
  if (/expired|deadline/.test(details)) {
    return "The quote or order expired before confirmation. Refresh it and review the updated terms.";
  }
  if (/chain changed|network changed|could not detect network/.test(details)) {
    return "The wallet network changed. Switch back to Hardhat Local and retry.";
  }
  return candidates.find((message) =>
    typeof message === "string" &&
    message.trim() &&
    !/^(could not coalesce error|internal json-rpc error\.?)$/i.test(message.trim())
  ) || "Transaction failed. Check balances, slippage, liquidity, and network.";
}
const NAV_ITEMS = [
  { id: "about", label: "About", Icon: Sparkles },
  { id: "dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { id: "swap", label: "Trade", Icon: ArrowLeftRight },
  { id: "liquidity", label: "Liquidity", Icon: Plus },
  { id: "portfolio", label: "Portfolio", Icon: Wallet },
  { id: "activity", label: "Activity", Icon: Activity },
  { id: "analytics", label: "Analytics", Icon: BarChart3 },
  { id: "settings", label: "Settings", Icon: Settings }
];

function App() {
  const [provider, setProvider] = useState(null);
  const [account, setAccount] = useState("");
  const [chainId, setChainId] = useState(null);
  const [page, setPage] = useState("about");
  const [tradeMode, setTradeMode] = useState("swap");
  const [inputSymbol, setInputSymbol] = useState("ETH");
  const [outputSymbol, setOutputSymbol] = useState("ORBT");
  const [amount, setAmount] = useState("");
  const [limitTargetRate, setLimitTargetRate] = useState("");
  const [limitOrders, setLimitOrders] = useState([]);
  const [limitOrderExpiry, setLimitOrderExpiry] = useState("7");
  const [checkingLimitOrderId, setCheckingLimitOrderId] = useState("");
  const [cashoutAmount, setCashoutAmount] = useState("");
  const [cashoutRate, setCashoutRate] = useState("");
  const [cashoutMethod, setCashoutMethod] = useState("Bank");
  const [cashoutRecipient, setCashoutRecipient] = useState("");
  const [cashoutResult, setCashoutResult] = useState(null);
  const [quoteRaw, setQuoteRaw] = useState(null);
  const [quoteUpdatedAt, setQuoteUpdatedAt] = useState(0);
  const [quoteClock, setQuoteClock] = useState(Date.now());
  const [quoteRefreshKey, setQuoteRefreshKey] = useState(0);
  const [quoteError, setQuoteError] = useState("");
  const [priceImpact, setPriceImpact] = useState(null);
  const [balances, setBalances] = useState({});
  const [poolStates, setPoolStates] = useState({});
  const [lpBalances, setLpBalances] = useState({});
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityTypeFilter, setActivityTypeFilter] = useState("all");
  const [activityPairFilter, setActivityPairFilter] = useState("all");
  const [activityDateFilter, setActivityDateFilter] = useState("all");
  const [activitySearch, setActivitySearch] = useState("");
  const [activitySort, setActivitySort] = useState("newest");
  const [activityPage, setActivityPage] = useState(0);
  const [selectedActivity, setSelectedActivity] = useState(null);
  const [activityTransaction, setActivityTransaction] = useState(null);
  const [activityDetailsLoading, setActivityDetailsLoading] = useState(false);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");
  const [analyticsRange, setAnalyticsRange] = useState("all");
  const [analyticsPairFilter, setAnalyticsPairFilter] = useState("all");
  const [analyticsLastUpdated, setAnalyticsLastUpdated] = useState(null);
  const [analyticsRefreshKey, setAnalyticsRefreshKey] = useState(0);
  const [loading, setLoading] = useState("");
  const [refreshingWalletData, setRefreshingWalletData] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [gasEstimate, setGasEstimate] = useState("");
  const [notice, setNotice] = useState(null);
  const [slippage, setSlippage] = useState(SLIPPAGE_DEFAULT);
  const [liquiditySymbol, setLiquiditySymbol] = useState("ORBT");
  const [liquidityField, setLiquidityField] = useState("ETH");
  const [liquidityAmount, setLiquidityAmount] = useState("");
  const [removePercent, setRemovePercent] = useState("25");
  const [swapConfirmationOpen, setSwapConfirmationOpen] = useState(false);
  const [feeBps, setFeeBps] = useState(null);
  const [usdcOwner, setUsdcOwner] = useState("");
  const [faucetLoading, setFaucetLoading] = useState(false);
  const [topbarScrolled, setTopbarScrolled] = useState(false);

  const tokenConfigs = useMemo(() => [
    { symbol: "ORBT", address: deployment.orbitAddress || deployment.tokenAddress, decimals: 18, name: "ORBIT Token" },
    { symbol: "USDC", address: deployment.usdcAddress, decimals: 6, name: "Mock USD Coin" }
  ].filter((token) => Boolean(token.address)), []);
  const tokenFor = useCallback((symbol) => {
    if (symbol === "ETH") return ETH_TOKEN_CONFIG;
    return tokenConfigs.find((token) => token.symbol === symbol);
  }, [tokenConfigs]);
  const networkName = chainId === 31337 ? "Hardhat Local" : chainId ? `Chain ${chainId}` : "Not connected";
  const expectedChainId = 31337;
  const networkMatches = chainId === expectedChainId;
  const configured = Number(deployment.chainId) === expectedChainId &&
    Boolean(deployment.dexAddress && tokenConfigs.length);
  const tokenIn = tokenFor(inputSymbol);
  const tokenOut = tokenFor(outputSymbol);
  const activeToken = tokenFor(liquiditySymbol);
  const dex = useMemo(() => {
    if (!provider || !configured || !networkMatches) return null;
    return createDexContract(deployment.dexAddress, provider);
  }, [provider, configured, networkMatches]);
  const orderBook = useMemo(() => {
    if (!provider || !configured || !networkMatches || !deployment.limitOrderAddress) return null;
    return createLimitOrderContract(deployment.limitOrderAddress, provider);
  }, [provider, configured, networkMatches]);
  const quote = useMemo(() => {
    if (!quoteRaw || !tokenOut) return "";
    return formatTokenAmount(quoteRaw, tokenOut.decimals, 8);
  }, [quoteRaw, tokenOut]);
  const parsedAmount = useMemo(() => {
    if (!amount || !tokenIn) return null;
    try {
      return parseTokenAmount(amount, tokenIn.decimals);
    } catch {
      return null;
    }
  }, [amount, tokenIn]);
  const parsedLimitTargetRate = useMemo(() => {
    if (!limitTargetRate) return null;
    try {
      return parseLimitRate(limitTargetRate);
    } catch {
      return null;
    }
  }, [limitTargetRate]);
  const limitMinimumOutput = useMemo(() => {
    if (parsedAmount === null || parsedLimitTargetRate === null || !tokenIn || !tokenOut) return null;
    try {
      return minimumOutputForRate(
        parsedAmount,
        tokenIn.decimals,
        tokenOut.decimals,
        parsedLimitTargetRate
      );
    } catch {
      return null;
    }
  }, [parsedAmount, parsedLimitTargetRate, tokenIn, tokenOut]);
  const parsedCashoutAmount = useMemo(() => {
    if (!cashoutAmount) return null;
    try {
      return parseUnits(cashoutAmount, USDC_DECIMALS);
    } catch {
      return null;
    }
  }, [cashoutAmount]);
  const parsedCashoutRate = useMemo(() => {
    if (!cashoutRate) return null;
    try {
      return parsePkrRate(cashoutRate);
    } catch {
      return null;
    }
  }, [cashoutRate]);
  const cashoutEstimate = parsedCashoutAmount !== null && parsedCashoutRate !== null
    ? estimatePkrPayout(parsedCashoutAmount, parsedCashoutRate)
    : null;
  const cashoutExceedsBalance = parsedCashoutAmount !== null &&
    parsedCashoutAmount > (balances.USDC ?? 0n);
  const currentInputBalance = balances[inputSymbol] ?? 0n;
  const amountExceedsBalance = parsedAmount !== null && parsedAmount > currentInputBalance;
  const slippageBps = useMemo(() => {
    const value = Number(slippage);
    if (!Number.isFinite(value) || value <= 0 || value > 50) return null;
    return BigInt(Math.round(value * 100));
  }, [slippage]);
  const minimumAmountOut = quoteRaw !== null && slippageBps !== null
    ? quoteRaw * (10_000n - slippageBps) / 10_000n
    : null;
  const quoteRemainingSeconds = quoteUpdatedAt
    ? Math.max(0, Math.ceil((QUOTE_VALIDITY_MS - (quoteClock - quoteUpdatedAt)) / 1000))
    : null;
  const quoteIsExpired = quoteUpdatedAt > 0 && quoteClock - quoteUpdatedAt >= QUOTE_VALIDITY_MS;

  useEffect(() => {
    let active = true;
    if (!dex) {
      setFeeBps(null);
      return undefined;
    }
    dex.FEE_BPS().then((value) => {
      if (active) setFeeBps(value);
    }).catch((error) => {
      console.error("Could not read the configured swap fee.", error);
      if (active) setFeeBps(null);
    });
    return () => { active = false; };
  }, [dex]);

  const updateWalletData = useCallback(async () => {
    if (!provider || !account || !configured || !networkMatches) return;
    setRefreshingWalletData(true);
    try {
      const currentBalances = await readWalletAssets(provider, account, tokenConfigs);
      setBalances(currentBalances);
      const poolEntries = await Promise.all(tokenConfigs.map(async (token) => {
        const state = await readPool(dex || createDexContract(deployment.dexAddress, provider), token.address);
        const poolId = await (dex || createDexContract(deployment.dexAddress, provider))
          .getPoolId(ETH_ADDRESS, token.address);
        const lp = await (dex || createDexContract(deployment.dexAddress, provider))
          .liquidityOf(poolId, account);
        return [token.symbol, { ...state, poolId, userLiquidity: lp }];
      }));
      setPoolStates(Object.fromEntries(poolEntries));
      setLpBalances(Object.fromEntries(poolEntries.map(([symbol, state]) => [symbol, state.userLiquidity])));
    } catch (error) {
      console.error("Could not refresh ORBIT wallet and pool state.", error);
      setNotice({ type: "error", text: "Unable to load current balances or pool data. Check your wallet network and RPC connection." });
    } finally {
      setRefreshingWalletData(false);
    }
  }, [provider, account, configured, networkMatches, tokenConfigs, dex]);

  useEffect(() => {
    if (!window.ethereum) return undefined;
    const ethereum = window.ethereum;
    let active = true;
    const initializeWallet = async () => {
      try {
        const browserProvider = new BrowserProvider(ethereum);
        const network = await browserProvider.getNetwork();
        if (!active) return;
        setProvider(browserProvider);
        setChainId(Number(network.chainId));
      } catch (error) {
        console.error("Could not restore the wallet connection.", error);
        if (active) setNotice({ type: "error", text: "Could not read the wallet connection. Try refreshing the page." });
      }
    };
    const onAccountsChanged = (accounts) => {
      setAccount(accounts[0] || "");
      if (!accounts[0]) setPage("about");
      setBalances({});
      setPoolStates({});
      setActivity([]);
      setLimitOrders([]);
      setCashoutResult(null);
      setCashoutRecipient("");
      setAmount("");
      setQuoteRaw(null);
      setQuoteUpdatedAt(0);
    };
    const onChainChanged = (nextChain) => {
      setProvider(new BrowserProvider(ethereum));
      setChainId(Number.parseInt(nextChain, 16));
      setBalances({});
      setPoolStates({});
      setActivity([]);
      setLimitOrders([]);
      setCashoutResult(null);
      setCashoutRecipient("");
      setQuoteRaw(null);
      setQuoteUpdatedAt(0);
    };
    const canListen = typeof ethereum.on === "function";
    if (canListen) {
      ethereum.on("accountsChanged", onAccountsChanged);
      ethereum.on("chainChanged", onChainChanged);
    }
    initializeWallet();
    return () => {
      active = false;
      if (canListen && typeof ethereum.removeListener === "function") {
        ethereum.removeListener("accountsChanged", onAccountsChanged);
        ethereum.removeListener("chainChanged", onChainChanged);
      }
    };
  }, []);

  useEffect(() => {
    updateWalletData();
  }, [updateWalletData]);

  useEffect(() => {
    const onScroll = () => setTopbarScrolled(window.scrollY > 18);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!quoteUpdatedAt) return undefined;
    const timer = window.setInterval(() => setQuoteClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [quoteUpdatedAt]);

  useEffect(() => {
    let cancelled = false;
    const getQuote = async () => {
      setQuoteRaw(null);
      setQuoteUpdatedAt(0);
      setQuoteError("");
      setPriceImpact(null);
      setQuoting(false);
      if (!dex || !tokenIn || !tokenOut || !parsedAmount || parsedAmount <= 0n || tokenIn.symbol === tokenOut.symbol) {
        return;
      }
      setQuoting(true);
      try {
        const result = await dex.quote(tokenIn.address, tokenOut.address, parsedAmount);
        if (!cancelled) {
          setQuoteRaw(result.amountOut);
          setPriceImpact(result.priceImpactBps);
          setQuoteUpdatedAt(Date.now());
        }
      } catch (error) {
        console.warn("Could not retrieve the current pool quote.", error);
        if (!cancelled) {
          setQuoteRaw(null);
          setPriceImpact(null);
          setQuoteError(getTransactionErrorMessage(error));
        }
      } finally {
        if (!cancelled) setQuoting(false);
      }
    };
    const timer = window.setTimeout(getQuote, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dex, tokenIn, tokenOut, parsedAmount, quoteRefreshKey]);

  useEffect(() => {
    let active = true;
    const usdc = tokenConfigs.find((token) => token.symbol === "USDC");
    setUsdcOwner("");
    if (!provider || !configured || !networkMatches || !usdc) return undefined;
    createTokenContract(usdc.address, provider).owner().then((owner) => {
      if (active) setUsdcOwner(owner);
    }).catch((error) => {
      console.error("Could not read the Mock USDC faucet owner.", error);
      if (active) setNotice({ type: "error", text: "Could not verify the Mock USDC faucet owner from this RPC." });
    });
    return () => { active = false; };
  }, [provider, configured, networkMatches, tokenConfigs]);

  useEffect(() => {
    let active = true;
    const loadOrders = async () => {
      if (!orderBook || !account) {
        setLimitOrders([]);
        return;
      }
      try {
        const orders = await readLimitOrders(orderBook);
        if (active) setLimitOrders(orders);
      } catch (error) {
        console.error("Could not load on-chain limit orders.", error);
        if (active) setNotice({ type: "error", text: getTransactionErrorMessage(error) });
      }
    };
    loadOrders();
    return () => { active = false; };
  }, [orderBook, account, page]);

  useEffect(() => {
    let cancelled = false;
    const estimateSwapFee = async () => {
      setGasEstimate("");
      if (!dex || !account || !networkMatches || !parsedAmount || !quoteRaw || !slippageBps || amountExceedsBalance) return;
      try {
        const deadline = BigInt(Math.floor(Date.now() / 1000) + TRANSACTION_DEADLINE_SECONDS);
        const minOut = quoteRaw * (10_000n - slippageBps) / 10_000n;
        const overrides = tokenIn.address === ETH_ADDRESS
          ? { from: account, value: parsedAmount }
          : { from: account };
        const [gasLimit, feeData] = await Promise.all([
          dex.swapExactInput.estimateGas(
            tokenIn.address,
            tokenOut.address,
            parsedAmount,
            minOut,
            deadline,
            overrides
          ),
          provider.getFeeData()
        ]);
        const gasPrice = feeData.maxFeePerGas ?? feeData.gasPrice;
        if (!cancelled && gasPrice) setGasEstimate(formatTokenAmount(gasLimit * gasPrice, 18, 6));
      } catch (error) {
        console.warn("Network fee estimate is unavailable for this swap.", error);
      }
    };
    estimateSwapFee();
    return () => { cancelled = true; };
  }, [dex, account, networkMatches, parsedAmount, quoteRaw, slippageBps, amountExceedsBalance, tokenIn, tokenOut, provider]);

  useEffect(() => {
    let cancelled = false;
    const loadHistory = async () => {
      if (!dex || !account || !deployment.deploymentBlock) {
        setActivity([]);
        setActivityLoading(false);
        return;
      }
      setActivityLoading(true);
      try {
        const events = await readActivity(
          dex,
          account,
          Number(deployment.deploymentBlock),
          deployment.explorerUrl || ""
        );
        if (!cancelled) setActivity(events);
      } catch (error) {
        console.error("Could not load contract event history.", error);
        if (!cancelled) setNotice({ type: "error", text: "Could not load on-chain activity. The network RPC may limit historical event queries." });
      } finally {
        if (!cancelled) setActivityLoading(false);
      }
    };
    loadHistory();
    return () => { cancelled = true; };
  }, [dex, account, page]);

  useEffect(() => {
    let cancelled = false;
    let refreshTimer;
    let currentData = null;
    let refreshing = false;
    if (page !== "analytics") return undefined;
    if (!dex || !deployment.deploymentBlock) {
      setAnalyticsData(null);
      setAnalyticsError("");
      setAnalyticsLoading(false);
      setAnalyticsLastUpdated(null);
      return undefined;
    }
    const syncAnalytics = async (initialLoad = false) => {
      if (refreshing) return;
      refreshing = true;
      if (initialLoad) setAnalyticsLoading(true);
      try {
        const data = currentData
          ? await refreshMarketAnalytics(dex, currentData, tokenConfigs)
          : await loadMarketAnalytics(dex, Number(deployment.deploymentBlock), tokenConfigs);
        if (!cancelled) {
          currentData = data;
          setAnalyticsData(data);
          setAnalyticsLastUpdated(Date.now());
          setAnalyticsError("");
        }
      } catch (error) {
        console.error("Could not sync on-chain market analytics.", error);
        if (!cancelled) {
          if (initialLoad) setAnalyticsData(null);
          setAnalyticsError(error?.shortMessage || error?.message || "Could not sync event history from this network RPC.");
        }
      } finally {
        refreshing = false;
        if (initialLoad && !cancelled) setAnalyticsLoading(false);
      }
    };
    syncAnalytics(true).then(() => {
      if (!cancelled) refreshTimer = setInterval(() => syncAnalytics(), 15_000);
    });
    return () => {
      cancelled = true;
      if (refreshTimer) clearInterval(refreshTimer);
    };
  }, [page, dex, tokenConfigs, analyticsRefreshKey]);

  const connectWallet = async (enterApp = false) => {
    if (!window.ethereum) {
      setNotice({ type: "error", text: "MetaMask was not found. Install the wallet extension to connect." });
      return;
    }
    setLoading("wallet");
    try {
      const nextProvider = new BrowserProvider(window.ethereum);
      const accounts = await nextProvider.send("eth_requestAccounts", []);
      const network = await nextProvider.getNetwork();
      setProvider(nextProvider);
      setAccount(accounts[0] || "");
      setChainId(Number(network.chainId));
      setNotice(null);
      if (enterApp && accounts[0]) setPage("dashboard");
    } catch (error) {
      console.error("Wallet connection failed.", error);
      setNotice({ type: "error", text: error?.code === 4001 ? "Wallet connection was rejected." : "Could not connect to MetaMask." });
    } finally {
      setLoading("");
    }
  };

  const disconnectWallet = () => {
    setAccount("");
    setBalances({});
    setPoolStates({});
    setLpBalances({});
    setActivity([]);
    setLimitOrders([]);
    setCashoutResult(null);
    setCashoutRecipient("");
    setAmount("");
    setQuoteRaw(null);
    setQuoteUpdatedAt(0);
    setInputSymbol("ETH");
    setOutputSymbol("ORBT");
    setPage("about");
    setNotice(null);
  };

  const switchNetwork = async () => {
    if (!window.ethereum) return;
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: `0x${expectedChainId.toString(16)}` }]
      });
    } catch (error) {
      if (error?.code === 4902) {
        try {
          await window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [{
              chainId: `0x${expectedChainId.toString(16)}`,
              chainName: "Hardhat Local",
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: ["http://127.0.0.1:8545"]
            }]
          });
        } catch (addError) {
          console.error("Could not add the configured network.", addError);
          setNotice({ type: "error", text: "Could not add the required network to MetaMask." });
        }
      } else {
        console.error("Could not switch wallet network.", error);
        setNotice({ type: "error", text: error?.code === 4001 ? "Network switch was rejected." : "Could not switch the wallet network." });
      }
    }
  };

  const switchTokens = () => {
    if (inputSymbol === "ETH") {
      setInputSymbol(outputSymbol);
      setOutputSymbol("ETH");
    } else {
      setInputSymbol("ETH");
      setOutputSymbol(inputSymbol);
    }
    setAmount("");
    setQuoteRaw(null);
    setQuoteUpdatedAt(0);
  };

  const pickInputToken = (symbol) => {
    setInputSymbol(symbol);
    setOutputSymbol(symbol === "ETH" ? (outputSymbol === "ETH" ? "ORBT" : outputSymbol) : "ETH");
    setAmount("");
    setQuoteRaw(null);
    setQuoteUpdatedAt(0);
  };

  const pickOutputToken = (symbol) => {
    setOutputSymbol(symbol);
    setInputSymbol(symbol === "ETH" ? (inputSymbol === "ETH" ? "ORBT" : inputSymbol) : "ETH");
    setAmount("");
    setQuoteRaw(null);
    setQuoteUpdatedAt(0);
  };

  const performSwap = async () => {
    if (!dex || !account || !tokenIn || !tokenOut || parsedAmount === null || !quoteRaw || !slippageBps) return;
    if (parsedAmount <= 0n) {
      setNotice({ type: "error", text: "Enter an amount greater than zero." });
      return;
    }
    if (amountExceedsBalance) {
      setNotice({ type: "error", text: `Insufficient ${inputSymbol} balance.` });
      return;
    }
    if (!quoteUpdatedAt || Date.now() - quoteUpdatedAt >= QUOTE_VALIDITY_MS) {
      setQuoteRefreshKey((key) => key + 1);
      setNotice({ type: "info", text: "This quote expired. A fresh quote is loading; review it before confirming again." });
      return;
    }
    setLoading("swap");
    setNotice(null);
    try {
      const signer = await provider.getSigner();
      const writableDex = dex.connect(signer);
      if (tokenIn.address !== ETH_ADDRESS) {
        const token = createTokenContract(tokenIn.address, signer);
        const allowance = await token.allowance(account, deployment.dexAddress);
        if (allowance < parsedAmount) {
          setNotice({ type: "info", text: `Approve ${inputSymbol} in MetaMask to continue.` });
          const approval = await token.approve(deployment.dexAddress, MaxUint256);
          const approvalReceipt = await approval.wait();
          if (!approvalReceipt || approvalReceipt.status !== 1) {
            throw new Error("The token approval was not confirmed successfully.");
          }
        }
      }
      const latestQuote = await dex.quote(tokenIn.address, tokenOut.address, parsedAmount);
      if (latestQuote.amountOut !== quoteRaw || latestQuote.priceImpactBps !== priceImpact) {
        setQuoteRaw(latestQuote.amountOut);
        setPriceImpact(latestQuote.priceImpactBps);
        setQuoteUpdatedAt(Date.now());
        setSwapConfirmationOpen(false);
        setNotice({ type: "info", text: "The pool changed since this quote. Review the refreshed output and confirm again." });
        return;
      }
      const minOut = latestQuote.amountOut * (10_000n - slippageBps) / 10_000n;
      const deadline = BigInt(Math.floor(Date.now() / 1000) + TRANSACTION_DEADLINE_SECONDS);
      setSwapConfirmationOpen(false);
      const transaction = await writableDex.swapExactInput(
        tokenIn.address,
        tokenOut.address,
        parsedAmount,
        minOut,
        deadline,
        tokenIn.address === ETH_ADDRESS ? { value: parsedAmount } : {}
      );
      setNotice({ type: "pending", text: "Swap submitted. Waiting for on-chain confirmation…", hash: transaction.hash });
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) throw new Error("The swap transaction was not confirmed successfully.");
      setNotice({
        type: "success",
        text: "Swap confirmed on-chain.",
        hash: transaction.hash,
        explorerLink: deployment.explorerUrl ? `${deployment.explorerUrl}${transaction.hash}` : ""
      });
      setAmount("");
      setQuoteRaw(null);
      setQuoteUpdatedAt(0);
      await updateWalletData();
      setPage("activity");
    } catch (error) {
      console.error("Swap transaction failed.", error);
      setNotice({
        type: "error",
        text: error?.code === 4001
          ? "Transaction was rejected in MetaMask."
          : getTransactionErrorMessage(error)
      });
    } finally {
      setLoading("");
    }
  };

  const pool = poolStates[liquiditySymbol];
  const liquidityAmounts = useMemo(() => {
    if (!activeToken || !pool || !liquidityAmount) return { eth: "", token: "" };
    try {
      if (liquidityField === "ETH") {
        const ethRaw = parseEther(liquidityAmount);
        const tokenRaw = pool.reserveEth === 0n ? 0n : ethRaw * pool.reserveToken / pool.reserveEth;
        return { eth: liquidityAmount, token: formatUnits(tokenRaw, activeToken.decimals) };
      }
      const tokenRaw = parseUnits(liquidityAmount, activeToken.decimals);
      const ethRaw = pool.reserveToken === 0n ? 0n : tokenRaw * pool.reserveEth / pool.reserveToken;
      return { eth: formatEther(ethRaw), token: liquidityAmount };
    } catch {
      return { eth: "", token: "" };
    }
  }, [activeToken, pool, liquidityAmount, liquidityField]);

  const addLiquidity = async () => {
    if (!dex || !activeToken || !pool || !liquidityAmounts.eth || !liquidityAmounts.token || !account || !slippageBps) return;
    setLoading("add-liquidity");
    setNotice(null);
    try {
      const ethAmount = parseEther(liquidityAmounts.eth);
      const tokenAmount = parseUnits(liquidityAmounts.token, activeToken.decimals);
      if (ethAmount <= 0n || tokenAmount <= 0n) throw new Error("Enter a non-zero amount for both assets.");
      if (ethAmount > (balances.ETH ?? 0n)) throw new Error("Insufficient ETH balance.");
      if (tokenAmount > (balances[liquiditySymbol] ?? 0n)) throw new Error(`Insufficient ${liquiditySymbol} balance.`);
      const expectedShares = estimateLiquidityMinted(ethAmount, tokenAmount, pool);
      const minimumShares = expectedShares * (10_000n - slippageBps) / 10_000n;
      if (minimumShares <= 0n) throw new Error("The deposit is too small to mint LP shares at the current slippage setting.");
      const signer = await provider.getSigner();
      const token = createTokenContract(activeToken.address, signer);
      const allowance = await token.allowance(account, deployment.dexAddress);
      if (allowance < tokenAmount) {
        setNotice({ type: "info", text: `Approve ${liquiditySymbol} in MetaMask to continue.` });
        await (await token.approve(deployment.dexAddress, MaxUint256)).wait();
      }
      const transaction = await dex.connect(signer).addLiquidity(
        ETH_ADDRESS,
        activeToken.address,
        ethAmount,
        tokenAmount,
        minimumShares,
        BigInt(Math.floor(Date.now() / 1000) + TRANSACTION_DEADLINE_SECONDS),
        { value: ethAmount }
      );
      setNotice({ type: "pending", text: "Liquidity deposit submitted. Waiting for confirmation…", hash: transaction.hash });
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) throw new Error("The liquidity deposit did not confirm.");
      setNotice({
        type: "success",
        text: "Liquidity added. Your LP share is recorded on-chain.",
        hash: transaction.hash,
        explorerLink: deployment.explorerUrl ? `${deployment.explorerUrl}${transaction.hash}` : ""
      });
      setLiquidityAmount("");
      await updateWalletData();
      setPage("activity");
    } catch (error) {
      console.error("Adding liquidity failed.", error);
      setNotice({ type: "error", text: error?.code === 4001 ? "Transaction was rejected in MetaMask." : getTransactionErrorMessage(error) });
    } finally {
      setLoading("");
    }
  };

  const removeLiquidity = async () => {
    if (!dex || !activeToken || !pool || !account || !slippageBps) return;
    const lpBalance = lpBalances[liquiditySymbol] ?? 0n;
    const percent = Number(removePercent);
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
      setNotice({ type: "error", text: "Choose a withdrawal percentage from 1 to 100." });
      return;
    }
    const liquidity = lpBalance * BigInt(Math.floor(percent * 100)) / 10_000n;
    if (liquidity <= 0n) {
      setNotice({ type: "error", text: "You do not have enough LP shares to withdraw." });
      return;
    }
    setLoading("remove-liquidity");
    setNotice(null);
    try {
      const minEth = (liquidity * pool.reserveEth / pool.totalLiquidity) * (10_000n - slippageBps) / 10_000n;
      const minToken = (liquidity * pool.reserveToken / pool.totalLiquidity) * (10_000n - slippageBps) / 10_000n;
      const transaction = await dex.connect(await provider.getSigner()).removeLiquidity(
        ETH_ADDRESS,
        activeToken.address,
        liquidity,
        minEth,
        minToken,
        BigInt(Math.floor(Date.now() / 1000) + TRANSACTION_DEADLINE_SECONDS)
      );
      setNotice({ type: "pending", text: "Withdrawal submitted. Waiting for confirmation…", hash: transaction.hash });
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) throw new Error("The liquidity withdrawal did not confirm.");
      setNotice({
        type: "success",
        text: "Liquidity withdrawn successfully.",
        hash: transaction.hash,
        explorerLink: deployment.explorerUrl ? `${deployment.explorerUrl}${transaction.hash}` : ""
      });
      await updateWalletData();
      setPage("activity");
    } catch (error) {
      console.error("Removing liquidity failed.", error);
      setNotice({ type: "error", text: error?.code === 4001 ? "Transaction was rejected in MetaMask." : getTransactionErrorMessage(error) });
    } finally {
      setLoading("");
    }
  };

  const getBalance = (symbol) => {
    const value = balances[symbol] ?? 0n;
    const decimals = symbol === "ETH" ? 18 : tokenFor(symbol)?.decimals ?? 18;
    return formatTokenAmount(value, decimals, 5);
  };

  const getTokenSymbol = (address) => {
    if (address === ETH_ADDRESS) return "ETH";
    return tokenConfigs.find((token) => token.address.toLowerCase() === address.toLowerCase())?.symbol ?? "Token";
  };

  const activityAmount = (value, address) => {
    const token = tokenFor(getTokenSymbol(address));
    return formatActivityAmount(value, address, tokenConfigs)
      .replace("Token", token?.symbol ?? "Token");
  };

  const openActivityDetails = async (item) => {
    setSelectedActivity(item);
    setActivityTransaction(null);
    setActivityDetailsLoading(true);
    try {
      const [transaction, receipt] = await Promise.all([
        provider.getTransaction(item.hash),
        provider.getTransactionReceipt(item.hash)
      ]);
      setActivityTransaction({
        from: transaction?.from || item.wallet,
        to: transaction?.to || deployment.dexAddress,
        gasUsed: receipt?.gasUsed ?? null,
        gasPrice: receipt?.gasPrice ?? transaction?.gasPrice ?? null,
        status: receipt ? (receipt.status === 1 ? "Confirmed" : "Failed") : "Unknown"
      });
    } catch (error) {
      console.error("Could not load transaction details.", error);
      setNotice({ type: "error", text: error?.shortMessage || error?.message || "Transaction details are unavailable from this RPC." });
    } finally {
      setActivityDetailsLoading(false);
    }
  };

  const copyActivityValue = async (value) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(value);
      setNotice({ type: "success", text: "Copied to clipboard." });
    } catch (error) {
      setNotice({ type: "error", text: error?.message || "Could not copy this value." });
    }
  };

  const setAmountFromPercent = async (percent) => {
    const balance = currentInputBalance;
    let portion = balance * BigInt(percent) / 100n;
    if (percent === 100 && tokenIn.address === ETH_ADDRESS && account) {
      if (!dex || !slippageBps) {
        setNotice({ type: "error", text: "Connect to the configured network and enter a valid slippage tolerance before using MAX ETH." });
        return;
      }
      try {
        const estimateAmount = balance * 95n / 100n;
        if (estimateAmount <= 0n) throw new Error("Insufficient ETH balance to estimate a swap.");
        const deadline = BigInt(Math.floor(Date.now() / 1000) + TRANSACTION_DEADLINE_SECONDS);
        const [quoteResult, feeData] = await Promise.all([
          dex.quote(tokenIn.address, tokenOut.address, estimateAmount),
          provider.getFeeData()
        ]);
        const estimateMinOut = quoteResult.amountOut * (10_000n - slippageBps) / 10_000n;
        const gasLimit = await dex.swapExactInput.estimateGas(
          tokenIn.address,
          tokenOut.address,
          estimateAmount,
          estimateMinOut,
          deadline,
          { from: account, value: estimateAmount }
        );
        const gasPrice = feeData.maxFeePerGas ?? feeData.gasPrice;
        if (!gasPrice) throw new Error("The wallet RPC did not provide a gas price.");
        const gasReserve = gasLimit * gasPrice * 120n / 100n;
        if (balance <= gasReserve) throw new Error("Insufficient ETH to cover both the swap and network fee.");
        portion = balance - gasReserve;
      } catch (error) {
        console.error("Could not calculate a gas-safe maximum swap amount.", error);
        setNotice({ type: "error", text: getTransactionErrorMessage(error) });
        return;
      }
    }
    setAmount(formatUnits(portion, tokenIn.decimals).replace(/\.?0+$/, ""));
    setQuoteRaw(null);
    setQuoteUpdatedAt(0);
  };

  const selectTradeMode = (mode) => {
    setTradeMode(mode);
    if (mode === "buy" || mode === "sell") {
      const selectedToken = inputSymbol !== "ETH"
        ? inputSymbol
        : outputSymbol !== "ETH"
          ? outputSymbol
          : tokenConfigs[0]?.symbol || "ORBT";
      if (mode === "buy") {
        setInputSymbol("ETH");
        setOutputSymbol(selectedToken);
      } else {
        setInputSymbol(selectedToken);
        setOutputSymbol("ETH");
      }
      setAmount("");
    }
    setQuoteRaw(null);
    setQuoteUpdatedAt(0);
  };

  const createLimitOrder = async () => {
    if (!account || !networkMatches || !dex || !orderBook) {
      setNotice({ type: "error", text: "Deploy the ORBIT limit-order contract and connect MetaMask to Hardhat Local first." });
      return;
    }
    if (!tokenIn || !tokenOut || tokenIn.symbol === tokenOut.symbol || parsedAmount === null || parsedAmount <= 0n || limitMinimumOutput === null || limitMinimumOutput <= 0n) {
      setNotice({ type: "error", text: "Enter a valid amount and token pair for this limit order." });
      return;
    }
    if (amountExceedsBalance) {
      setNotice({ type: "error", text: `Insufficient ${inputSymbol} balance for this order.` });
      return;
    }
    if (parsedLimitTargetRate === null || parsedLimitTargetRate <= 0n) {
      setNotice({ type: "error", text: "Enter a positive target output-per-input rate." });
      return;
    }
    if (amountExceedsBalance) {
      setNotice({ type: "error", text: `Insufficient ${inputSymbol} balance for this order.` });
      return;
    }

    setLoading("limit-order");
    setNotice(null);
    try {
      const signer = await provider.getSigner();
      if (tokenIn.address !== ETH_ADDRESS) {
        const token = createTokenContract(tokenIn.address, signer);
        const allowance = await token.allowance(account, deployment.limitOrderAddress);
        if (allowance < parsedAmount) {
          setNotice({ type: "info", text: `Approve ${inputSymbol} so the local order contract can escrow this amount.` });
          const approval = await token.approve(deployment.limitOrderAddress, parsedAmount);
          const approvalReceipt = await approval.wait();
          if (!approvalReceipt || approvalReceipt.status !== 1) {
            throw new Error("The token approval was not confirmed successfully.");
          }
        }
      }
      const expiresAt = BigInt(Math.floor(Date.now() / 1000) + Number(limitOrderExpiry) * 24 * 60 * 60);
      const orderBookWithSigner = orderBook.connect(signer);
      const transaction = await orderBookWithSigner.createOrder(
        tokenIn.address,
        tokenOut.address,
        parsedAmount,
        limitMinimumOutput,
        expiresAt,
        tokenIn.address === ETH_ADDRESS ? { value: parsedAmount } : {}
      );
      setNotice({ type: "pending", text: "Limit order submitted. Waiting for escrow confirmation…", hash: transaction.hash });
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) throw new Error("The limit order was not confirmed successfully.");
      setLimitOrders(await readLimitOrders(orderBook));
      setAmount("");
      setLimitTargetRate("");
      setNotice({
        type: "success",
        text: "On-chain limit order created. Its input funds are held by the local order contract until execution or cancellation.",
        hash: transaction.hash
      });
    } catch (error) {
      console.error("Creating the on-chain limit order failed.", error);
      setNotice({ type: "error", text: error?.code === 4001 ? "Limit-order transaction was rejected in MetaMask." : getTransactionErrorMessage(error) });
    } finally {
      setLoading("");
    }
  };

  const checkLimitOrder = async (order) => {
    if (!dex || !orderBook || !networkMatches) {
      setNotice({ type: "error", text: "Connect to the configured Hardhat Local deployment to check this on-chain order." });
      return;
    }
    setCheckingLimitOrderId(order.id);
    try {
      const quoteResult = await dex.quote(order.tokenIn, order.tokenOut, order.amountIn);
      const ready = quoteResult.amountOut >= order.minAmountOut;
      setLimitOrders((orders) => orders.map((item) => item.id === order.id
        ? {
          ...item,
          lastRate: getExchangeRateScaled(
            quoteResult.amountOut,
            tokenFor(getTokenSymbol(order.tokenOut)).decimals,
            order.amountIn,
            tokenFor(getTokenSymbol(order.tokenIn)).decimals
          ).toString(),
          lastOutput: quoteResult.amountOut.toString(),
          ready
        }
        : item));
      setNotice({
        type: ready ? "success" : "info",
        text: ready
          ? "Target reached at the latest quote. Submit the on-chain execution transaction to fill this order."
          : "Target not reached. Escrow remains locked; the contract will reject execution until the minimum output is met."
      });
    } catch (error) {
      console.error("Could not check the demo limit order.", error);
      setNotice({ type: "error", text: getTransactionErrorMessage(error) });
    } finally {
      setCheckingLimitOrderId("");
    }
  };

  const executeLimitOrder = async (order) => {
    if (!orderBook || !account || !networkMatches) {
      setNotice({ type: "error", text: "Connect to Hardhat Local to execute this on-chain order." });
      return;
    }
    setLoading(`execute-order-${order.id}`);
    setNotice(null);
    try {
      const transaction = await orderBook.connect(await provider.getSigner()).executeOrder(order.id);
      setNotice({ type: "pending", text: "Limit-order execution submitted. Waiting for confirmation…", hash: transaction.hash });
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) throw new Error("The limit order did not execute successfully.");
      setLimitOrders(await readLimitOrders(orderBook));
      setNotice({ type: "success", text: "Limit order filled. Output was sent to its owner.", hash: transaction.hash });
      await updateWalletData();
    } catch (error) {
      console.error("Executing the on-chain limit order failed.", error);
      setNotice({ type: "error", text: error?.code === 4001 ? "Order execution was rejected in MetaMask." : getTransactionErrorMessage(error) });
    } finally {
      setLoading("");
    }
  };

  const cancelLimitOrder = async (order) => {
    if (!orderBook || !account || !networkMatches) {
      setNotice({ type: "error", text: "Connect to Hardhat Local to cancel this on-chain order." });
      return;
    }
    setLoading(`cancel-order-${order.id}`);
    setNotice(null);
    try {
      const transaction = await orderBook.connect(await provider.getSigner()).cancelOrder(order.id);
      setNotice({ type: "pending", text: "Cancellation submitted. Waiting for escrow return…", hash: transaction.hash });
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) throw new Error("The limit order was not cancelled successfully.");
      setLimitOrders(await readLimitOrders(orderBook));
      setNotice({ type: "success", text: "Order cancelled and its remaining input funds returned to your wallet.", hash: transaction.hash });
      await updateWalletData();
    } catch (error) {
      console.error("Cancelling the on-chain limit order failed.", error);
      setNotice({ type: "error", text: error?.code === 4001 ? "Order cancellation was rejected in MetaMask." : getTransactionErrorMessage(error) });
    } finally {
      setLoading("");
    }
  };

  const refreshLimitOrders = async () => {
    if (!orderBook || !account) return;
    setLoading("refresh-orders");
    try {
      setLimitOrders(await readLimitOrders(orderBook));
    } catch (error) {
      console.error("Could not refresh on-chain limit orders.", error);
      setNotice({ type: "error", text: getTransactionErrorMessage(error) });
    } finally {
      setLoading("");
    }
  };

  const requestMockUsdc = async () => {
    const usdc = tokenConfigs.find((token) => token.symbol === "USDC");
    if (!account || !networkMatches || !configured || !usdc || account.toLowerCase() !== usdcOwner.toLowerCase()) {
      setNotice({ type: "error", text: "Only the Mock USDC token owner can use this faucet on Hardhat Local." });
      return;
    }
    setFaucetLoading(true);
    setNotice(null);
    try {
      const token = createTokenContract(usdc.address, await provider.getSigner());
      const transaction = await token.mint(account, 1_000n * 10n ** BigInt(usdc.decimals));
      setNotice({ type: "pending", text: "Faucet mint submitted. Waiting for confirmation…", hash: transaction.hash });
      const receipt = await transaction.wait();
      if (!receipt || receipt.status !== 1) throw new Error("The Mock USDC mint was not confirmed successfully.");
      setNotice({ type: "success", text: "1,000 mock USDC added to your local demo wallet.", hash: transaction.hash });
      await updateWalletData();
    } catch (error) {
      console.error("Mock USDC faucet request failed.", error);
      setNotice({ type: "error", text: error?.code === 4001 ? "Faucet request was rejected in MetaMask." : getTransactionErrorMessage(error) });
    } finally {
      setFaucetLoading(false);
    }
  };

  const submitCashoutDemo = (event) => {
    event.preventDefault();
    if (!account || !networkMatches || !configured) {
      setNotice({ type: "error", text: "Connect to the configured Hardhat Local deployment first." });
      return;
    }
    if (parsedCashoutAmount === null || parsedCashoutAmount <= 0n) {
      setNotice({ type: "error", text: "Enter a valid mock USDC amount." });
      return;
    }
    if (cashoutExceedsBalance) {
      setNotice({ type: "error", text: "The mock USDC amount exceeds your wallet balance." });
      return;
    }
    if (parsedCashoutRate === null || parsedCashoutRate <= 0n) {
      setNotice({ type: "error", text: "Enter a positive demo PKR rate per USDC." });
      return;
    }
    if (!cashoutRecipient.trim()) {
      setNotice({ type: "error", text: "Enter a bank account or mobile-wallet destination for this simulated request." });
      return;
    }
    const estimatedPkr = estimatePkrPayout(parsedCashoutAmount, parsedCashoutRate);
    setCashoutResult({
      reference: `DEMO-${Date.now().toString(36).toUpperCase()}`,
      amount: formatTokenAmount(parsedCashoutAmount, USDC_DECIMALS, 6),
      estimatedPkr: formatTokenAmount(estimatedPkr, PKR_DECIMALS, 2),
      method: cashoutMethod
    });
    setCashoutRecipient("");
    setCashoutAmount("");
    setNotice({ type: "success", text: "Simulation created only. No USDC was transferred and no PKR payout was sent." });
  };

  const renderCashoutDemo = () => <div className="exchange-layout cashout-layout">
    <section className="swap-card cashout-card">
      <div className="card-heading"><div><span className="section-kicker">LOCAL DEMO ONLY</span><h2>USDC to PKR</h2></div><span className="token-icon usdc">$</span></div>
      <div className="cashout-warning" role="note">This deployment uses mock USDC. This form only calculates an estimate; it does not transfer tokens, access a bank, or send money to Easypaisa or JazzCash.</div>
      <form onSubmit={submitCashoutDemo}>
        <div className="setting-field">
          <label htmlFor="cashout-usdc">Mock USDC amount</label>
          <input id="cashout-usdc" inputMode="decimal" value={cashoutAmount} onChange={(event) => setCashoutAmount(event.target.value.replace(/[^\d.]/g, ""))} placeholder="0.00" />
          <small>Wallet balance: {getBalance("USDC")} mock USDC</small>
        </div>
        <div className="setting-field">
          <label htmlFor="cashout-rate">Demo rate (PKR per USDC)</label>
          <input id="cashout-rate" inputMode="decimal" value={cashoutRate} onChange={(event) => setCashoutRate(event.target.value.replace(/[^\d.]/g, ""))} placeholder="Enter a rate; no live rate is provided" />
        </div>
        <div className="setting-field">
          <label htmlFor="cashout-method">Payout destination type</label>
          <select id="cashout-method" value={cashoutMethod} onChange={(event) => setCashoutMethod(event.target.value)}>
            <option>Bank</option><option>Easypaisa</option><option>JazzCash</option>
          </select>
        </div>
        <div className="setting-field">
          <label htmlFor="cashout-recipient">{cashoutMethod === "Bank" ? "Account / IBAN" : "Mobile wallet number"}</label>
          <input id="cashout-recipient" autoComplete="off" value={cashoutRecipient} onChange={(event) => setCashoutRecipient(event.target.value)} placeholder={cashoutMethod === "Bank" ? "Demo destination only" : "03xx xxxxxxx"} />
        </div>
        <div className="cashout-estimate">
          <span>Estimated PKR</span>
          <strong>{cashoutEstimate === null ? "—" : `PKR ${formatTokenAmount(cashoutEstimate, PKR_DECIMALS, 2)}`}</strong>
        </div>
        {notice && <Notice notice={notice} clear={() => setNotice(null)} />}
        <button className="swap-button" type="submit" disabled={!account || !networkMatches || !configured || parsedCashoutAmount === null || parsedCashoutAmount <= 0n || parsedCashoutRate === null || parsedCashoutRate <= 0n || cashoutExceedsBalance || !cashoutRecipient.trim()}>
          Create simulated request
        </button>
      </form>
      {cashoutResult && <div className="cashout-result" role="status">
        <strong>Simulation only · not sent</strong>
        <span>{cashoutResult.amount} mock USDC → PKR {cashoutResult.estimatedPkr} · {cashoutResult.method}</span>
        <small>Reference: {cashoutResult.reference}</small>
      </div>}
    </section>
    <aside className="side-column"><div className="trust-card"><div className="trust-icon"><CircleHelp size={16} /></div><div><strong>No real payout provider</strong><p>A live conversion needs real USDC, a supported licensed off-ramp, and its KYC/payment integration. This local build deliberately sends nothing.</p></div></div></aside>
  </div>;

  const renderLimitOrders = () => <section className="swap-card limit-orders-card">
    <div className="card-heading">
      <div><span className="section-kicker">LOCAL ON-CHAIN ORDER BOOK</span><h2>Limit orders</h2></div>
      <div className="limit-order-heading-actions">
        <span className="live-tag">{orderBook ? "ESCROWED" : "DEPLOY REQUIRED"}</span>
        <button className="secondary-button" disabled={!orderBook || Boolean(loading)} onClick={refreshLimitOrders}>{loading === "refresh-orders" ? "Refreshing…" : "Refresh orders"}</button>
      </div>
    </div>
    <p className="disclaimer">Creating an order transfers its input funds into the order contract. Anyone can submit execution when the pool quote meets the minimum output before expiry; output always goes to the order owner. There is no background keeper or executor reward. The owner can cancel an open order to return its input funds. The list shows the latest 50 orders. Hardhat Local only; unaudited.</p>
    {!orderBook && <div className="network-hint">Run <code>npm run deploy:local</code> and refresh deployment data to use on-chain orders.</div>}
    {!limitOrders.length ? <EmptyState title="No on-chain orders" text={orderBook ? "Create an order above. Its status remains available after reconnecting this wallet." : "Deploy the local order-book contract first."} /> : <div className="limit-order-list">
      {limitOrders.map((order) => {
        const orderInput = tokenFor(getTokenSymbol(order.tokenIn));
        const orderOutput = tokenFor(getTokenSymbol(order.tokenOut));
        const currentRate = order.lastRate ? formatTokenAmount(BigInt(order.lastRate), LIMIT_RATE_DECIMALS, 6) : "Not checked";
        const targetRate = orderInput && orderOutput
          ? formatTokenAmount(getExchangeRateScaled(order.minAmountOut, orderOutput.decimals, order.amountIn, orderInput.decimals), LIMIT_RATE_DECIMALS, 6)
          : "—";
        const open = order.status === 1;
        const expired = open && Date.now() >= order.expiresAt * 1000;
        const isOwner = account.toLowerCase() === order.owner.toLowerCase();
        const statusLabel = !open ? (order.status === 2 ? "Filled" : "Cancelled") : expired ? "Expired · funds returnable" : order.ready ? "Target reached" : "Open";
        return <div className="limit-order-row" key={order.id}>
          <div className="limit-order-info">
            <strong>{orderInput ? formatTokenAmount(order.amountIn, orderInput.decimals) : "—"} {getTokenSymbol(order.tokenIn)} → {getTokenSymbol(order.tokenOut)}</strong>
            <small>Target ≥ {targetRate} {getTokenSymbol(order.tokenOut)} / {getTokenSymbol(order.tokenIn)}</small>
            <small>Minimum output: {orderOutput ? `${formatTokenAmount(order.minAmountOut, orderOutput.decimals)} ${orderOutput.symbol}` : "—"} · Expires {new Date(order.expiresAt * 1000).toLocaleString()}</small>
            <small>Owner: {shortAddress(order.owner)}</small>
            {order.lastOutput && orderOutput && <small>Latest quote: {currentRate} · {formatTokenAmount(BigInt(order.lastOutput), orderOutput.decimals)} {orderOutput.symbol}</small>}
          </div>
          <span className={`limit-ready ${expired ? "expired" : ""}`}>{statusLabel}</span>
          {open && <button className="secondary-button" disabled={!dex || !orderBook || expired || Boolean(checkingLimitOrderId) || Boolean(loading)} onClick={() => checkLimitOrder(order)}>
            {checkingLimitOrderId === order.id ? "Checking…" : "Check price"}
          </button>}
          {open && order.ready && !expired && <button className="secondary-button" disabled={Boolean(loading)} onClick={() => executeLimitOrder(order)}>
            {loading === `execute-order-${order.id}` ? "Submitting…" : "Execute order"}
          </button>}
          {open && isOwner && <button className="limit-cancel" disabled={Boolean(loading)} aria-label={`Cancel order ${order.id} and return its input funds`} onClick={() => cancelLimitOrder(order)}>
            {loading === `cancel-order-${order.id}` ? "Cancelling…" : expired ? "Withdraw funds" : "Cancel & return"}
          </button>}
        </div>;
      })}
    </div>}
  </section>;

  const renderSwap = () => (
    <>
    <div className="trade-mode-tabs" role="group" aria-label="Trade type">
      {[
        ["swap", "Swap"],
        ["buy", "Buy"],
        ["sell", "Sell"],
        ["limit", "Limit"],
        ["cashout", "USDC → PKR"]
      ].map(([mode, label]) => <motion.button key={mode} className={tradeMode === mode ? "selected" : ""} aria-pressed={tradeMode === mode} onClick={() => selectTradeMode(mode)} whileTap={{ scale: 0.96 }}>
        {label}
        {tradeMode === mode && <motion.span className="trade-tab-pill" layoutId="trade-mode-pill" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
      </motion.button>)}
    </div>
    {tradeMode === "cashout" ? renderCashoutDemo() : <motion.div key={tradeMode} className={`exchange-layout ${tradeMode === "limit" ? "limit-trade-layout" : ""}`} initial={{ opacity: 0, x: 12, scale: 0.995 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
      <motion.section className="swap-card" initial={{ opacity: 0, scale: 0.97, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}>
        <div className="card-heading">
          <div><span className="section-kicker">{tradeMode === "limit" ? "LOCAL DEMO ORDER" : "ORBIT AMM"}</span><h2>{tradeMode === "buy" ? `Buy ${outputSymbol}` : tradeMode === "sell" ? `Sell ${inputSymbol}` : tradeMode === "limit" ? "Limit order" : "Swap tokens"}</h2></div>
          <button className="icon-button" aria-label="Refresh wallet and pool data" disabled={refreshingWalletData} onClick={updateWalletData}><RefreshCw size={17} className={refreshingWalletData ? "spin" : ""} /></button>
        </div>
        <div className="token-panel">
          <div className="panel-label"><span>{tradeMode === "buy" ? "Pay with" : tradeMode === "sell" ? "Sell amount" : "You pay"}</span><span>Balance: {getBalance(inputSymbol)} {inputSymbol}</span></div>
          <div className="amount-row">
            <input aria-label={`Amount of ${inputSymbol}`} inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => {
              const maxDecimals = tokenIn?.decimals ?? 18;
              const [whole, fraction] = event.target.value.replace(/[^\d.]/g, "").split(".", 2);
              setAmount(fraction === undefined ? whole : `${whole}.${fraction.slice(0, maxDecimals)}`);
              setQuoteRaw(null);
              setQuoteUpdatedAt(0);
            }} />
            <label className="token-select"><span className={`token-icon ${inputSymbol.toLowerCase()}`}>{inputSymbol === "ETH" ? "Ξ" : inputSymbol === "USDC" ? "$" : "O"}</span>
              <select aria-label="Select input token" value={inputSymbol} disabled={tradeMode === "buy"} onChange={(event) => pickInputToken(event.target.value)}>
                {tradeMode === "sell" ? tokenConfigs.map((token) => <option key={token.symbol} value={token.symbol}>{token.symbol}</option>) : <option value="ETH">ETH</option>}
                {tradeMode === "swap" || tradeMode === "limit" ? tokenConfigs.map((token) => <option key={token.symbol} value={token.symbol}>{token.symbol}</option>) : null}
              </select>{tradeMode !== "buy" && <ChevronDown size={15} />}
            </label>
          </div>
          <div className="quick-amounts">{[25, 50, 75, 100].map((percent) => <button key={percent} onClick={() => setAmountFromPercent(percent)}>{percent === 100 ? "MAX" : `${percent}%`}</button>)}</div>
        </div>
        {tradeMode === "buy" || tradeMode === "sell"
          ? <div className="trade-direction-spacer" aria-hidden="true" />
          : <motion.button className="direction-toggle" onClick={switchTokens} aria-label="Reverse token pair" whileTap={{ rotate: 180, scale: 0.92 }} transition={{ duration: 0.25 }}><ArrowDown size={16} /></motion.button>}
        <div className="token-panel output-panel">
          <div className="panel-label"><span>{tradeMode === "buy" ? "You receive" : tradeMode === "sell" ? "Receive" : "You receive"}</span><span>Balance: {getBalance(outputSymbol)} {outputSymbol}</span></div>
          <div className="amount-row">
            <div className="output-amount">{quoting ? <span className="quote-loading">Calculating…</span> : quote ? <AnimatedNumber value={quote} decimals={8} /> : "0.00"}</div>
            <label className="token-select"><span className={`token-icon ${outputSymbol.toLowerCase()}`}>{outputSymbol === "ETH" ? "Ξ" : outputSymbol === "USDC" ? "$" : "O"}</span>
              <select aria-label="Select output token" value={outputSymbol} disabled={tradeMode === "sell"} onChange={(event) => pickOutputToken(event.target.value)}>
                {tradeMode === "buy" ? tokenConfigs.map((token) => <option key={token.symbol} value={token.symbol}>{token.symbol}</option>) : <option value="ETH">ETH</option>}
                {tradeMode === "swap" || tradeMode === "limit" ? tokenConfigs.map((token) => <option key={token.symbol} value={token.symbol}>{token.symbol}</option>) : null}
              </select>{tradeMode !== "sell" && <ChevronDown size={15} />}
            </label>
          </div>
        </div>
        {quoteRaw && (
          <div className="swap-preview">
            <div><span>Rate</span><strong>1 {inputSymbol} ≈ {parsedAmount && tokenOut ? formatExchangeRate(quoteRaw, tokenOut.decimals, parsedAmount, tokenIn.decimals) : "—"} {outputSymbol}</strong></div>
            <div><span>Pool fee</span><strong>{feeBps !== null ? `${formatTokenAmount(feeBps, 2, 2)}%` : "Loading…"}</strong></div>
            <div><span>Minimum received</span><strong>{minimumAmountOut !== null && tokenOut ? `${formatTokenAmount(minimumAmountOut, tokenOut.decimals)} ${outputSymbol}` : "—"}</strong></div>
            <div><span>Slippage tolerance</span><strong>{slippage}%</strong></div>
            <div><span>Price impact</span><strong>{priceImpact !== null ? `${formatTokenAmount(priceImpact, 2, 2)}%` : "—"}</strong></div>
            <div><span>Estimated network fee</span><strong>{gasEstimate ? `~${gasEstimate} ETH` : "Unavailable"}</strong></div>
            <div className="quote-validity" role="status" aria-live="polite">
              <span>{quoteIsExpired ? "Quote expired" : `Quote expires in ${quoteRemainingSeconds}s`}</span>
              <button className="text-button" onClick={() => {
                setQuoteRaw(null);
                setQuoteUpdatedAt(0);
                setQuoteRefreshKey((key) => key + 1);
              }}>Refresh quote</button>
            </div>
          </div>
        )}
        {tradeMode === "limit" && <div className="limit-target-field">
          <label htmlFor="limit-target-rate">Minimum rate</label>
          <div className="limit-rate-input">
            <input id="limit-target-rate" inputMode="decimal" value={limitTargetRate} onChange={(event) => {
              const [whole, fraction] = event.target.value.replace(/[^\d.]/g, "").split(".", 2);
              setLimitTargetRate(fraction === undefined ? whole : `${whole}.${fraction.slice(0, LIMIT_RATE_DECIMALS)}`);
            }} placeholder={`e.g. 2000 ${outputSymbol} per ${inputSymbol}`} />
            <span>{outputSymbol} / {inputSymbol}</span>
          </div>
          <small>{limitMinimumOutput && tokenOut ? `Escrowed order requires at least ${formatTokenAmount(limitMinimumOutput, tokenOut.decimals)} ${outputSymbol}.` : "Enter the minimum output per input."} Funds are locked in the order contract until filled or cancelled.</small>
          <label htmlFor="limit-order-expiry">Order expiry</label>
          <select id="limit-order-expiry" value={limitOrderExpiry} onChange={(event) => setLimitOrderExpiry(event.target.value)}>
            <option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option>
          </select>
        </div>}
        {priceImpact !== null && priceImpact >= 500n && <div className="network-hint quote-error" role="status">High price impact: this trade is large compared with the current pool. Review the minimum output before continuing.</div>}
        {quoteError && parsedAmount && <div className="network-hint quote-error" role="status">{quoteError}</div>}
        {notice && <Notice notice={notice} clear={() => setNotice(null)} />}
        {account && !networkMatches && <div className="network-hint">Switch MetaMask to {deployment.networkName || "the configured network"} to use this deployment.</div>}
        {account && networkMatches && !configured && <div className="network-hint">Deploy the ORBIT contracts first. Run <code>npm run deploy:local</code>.</div>}
        <button className="swap-button" disabled={Boolean(loading || (account && networkMatches && (!configured || (tradeMode === "limit" && (!orderBook || !limitMinimumOutput || limitMinimumOutput <= 0n)) || !parsedAmount || parsedAmount <= 0n || amountExceedsBalance || (tradeMode !== "limit" && (!quoteRaw || quoting || !slippageBps)))))} onClick={!account ? connectWallet : !networkMatches ? switchNetwork : tradeMode === "limit" ? createLimitOrder : quoteIsExpired ? () => { setQuoteRaw(null); setQuoteUpdatedAt(0); setQuoteRefreshKey((key) => key + 1); } : () => setSwapConfirmationOpen(true)}>
          {loading === "swap" ? <LoaderCircle size={18} className="spin" /> : !account ? <Wallet size={17} /> : null}
          {!account ? "Connect wallet" : !networkMatches ? "Switch network" : !configured ? "Contracts not deployed" : tradeMode === "limit" && !orderBook ? "Deploy order-book contract" : loading === "limit-order" ? "Submitting order…" : loading === "swap" ? "Waiting for confirmation…" : tradeMode === "limit" ? "Create escrow limit order" : !parsedAmount ? "Enter an amount" : amountExceedsBalance ? "Insufficient balance" : quoting ? "Getting quote…" : quoteIsExpired ? "Refresh quote" : !quoteRaw ? "Quote unavailable" : tradeMode === "buy" ? `Review buy ${outputSymbol}` : tradeMode === "sell" ? `Review sell ${inputSymbol}` : "Review swap"}
        </button>
        <div className="swap-footnote"><ShieldCheck size={13} /> Transactions settle directly on {networkName}</div>
      </motion.section>
      <aside className="side-column">
        {tokenConfigs.map((token) => {
          const state = poolStates[token.symbol];
          return <PoolCard key={token.symbol} token={token} state={state} />;
        })}
        <div className="trust-card"><div className="trust-icon"><CircleHelp size={16} /></div><div><strong>Demo-network assets</strong><p>ORBT and USDC here are test assets. No USD valuation is shown because this app has no price oracle.</p></div></div>
      </aside>
      {swapConfirmationOpen && <SwapConfirmationModal
        action={tradeMode === "buy" ? "Buy" : tradeMode === "sell" ? "Sell" : "Swap"}
        inputSymbol={inputSymbol}
        outputSymbol={outputSymbol}
        amount={amount}
        expectedOutput={quote}
        minimumOutput={minimumAmountOut !== null && tokenOut ? formatTokenAmount(minimumAmountOut, tokenOut.decimals) : "—"}
        exchangeRate={parsedAmount && tokenOut ? formatExchangeRate(quoteRaw, tokenOut.decimals, parsedAmount, tokenIn.decimals) : "—"}
        fee={feeBps !== null ? `${formatTokenAmount(feeBps, 2, 2)}%` : "—"}
        slippage={slippage}
        gasEstimate={gasEstimate}
        priceImpact={priceImpact !== null ? `${formatTokenAmount(priceImpact, 2, 2)}%` : "Unavailable"}
        quoteRemainingSeconds={quoteRemainingSeconds}
        quoteIsExpired={quoteIsExpired}
        loading={loading === "swap"}
        onCancel={() => setSwapConfirmationOpen(false)}
        onConfirm={performSwap}
        onRefresh={() => {
          setSwapConfirmationOpen(false);
          setQuoteRefreshKey((key) => key + 1);
        }}
      />}
    </motion.div>}
    {tradeMode === "limit" && renderLimitOrders()}
    </>
  );

  const renderLiquidity = () => {
    const lpBalance = lpBalances[liquiditySymbol] ?? 0n;
    const lpShare = pool?.totalLiquidity ? Number(lpBalance * 10_000n / pool.totalLiquidity) / 100 : 0;
    const tokenBalanceRaw = balances[liquiditySymbol] ?? 0n;
    const ethBalanceRaw = balances.ETH ?? 0n;
    let depositPreview = null;
    if (pool && activeToken && liquidityAmounts.eth && liquidityAmounts.token) {
      try {
        const ethAmount = parseEther(liquidityAmounts.eth);
        const tokenAmount = parseUnits(liquidityAmounts.token, activeToken.decimals);
        const shares = estimateLiquidityMinted(ethAmount, tokenAmount, pool);
        if (shares > 0n) {
          depositPreview = {
            ethAmount,
            tokenAmount,
            shares,
            minimumShares: slippageBps === null ? 0n : shares * (10_000n - slippageBps) / 10_000n,
            ownershipBps: (lpBalance + shares) * 10_000n / (pool.totalLiquidity + shares)
          };
        }
      } catch (error) {
        console.warn("Could not calculate the liquidity deposit preview.", error);
      }
    }
    const depositExceedsBalance = depositPreview &&
      (depositPreview.ethAmount > ethBalanceRaw || depositPreview.tokenAmount > tokenBalanceRaw);
    const withdrawalLiquidity = lpBalance * BigInt(Math.floor(Number(removePercent) * 100)) / 10_000n;
    const withdrawalPreview = pool?.totalLiquidity && withdrawalLiquidity > 0n
      ? estimateLiquidityWithdrawal(withdrawalLiquidity, pool)
      : null;
    return <section className="workspace-grid">
      <div className="swap-card">
        <div className="card-heading"><div><span className="section-kicker">POOL MANAGEMENT</span><h2>Add liquidity</h2></div><span className="live-tag"><span className="status-dot" /> LIVE</span></div>
        <div className="setting-field"><label htmlFor="liquidity-pair">Pool pair</label><select id="liquidity-pair" value={liquiditySymbol} onChange={(event) => setLiquiditySymbol(event.target.value)}>{tokenConfigs.map((token) => <option key={token.symbol} value={token.symbol}>ETH / {token.symbol}</option>)}</select></div>
        <div className="token-panel liquidity-input">
          <div className="panel-label"><span>Deposit ETH</span><span>Balance: {formatTokenAmount(ethBalanceRaw, 18)} ETH</span></div>
          <div className="amount-row"><input inputMode="decimal" placeholder="0.00" value={liquidityField === "ETH" ? liquidityAmount : liquidityAmounts.eth} onChange={(event) => { setLiquidityField("ETH"); setLiquidityAmount(event.target.value.replace(/[^\d.]/g, "")); }} /><span className="token-static"><span className="token-icon eth">Ξ</span> ETH</span></div>
        </div>
        <div className="direction-toggle"><Plus size={15} /></div>
        <div className="token-panel liquidity-input">
          <div className="panel-label"><span>Deposit {liquiditySymbol}</span><span>Balance: {formatTokenAmount(tokenBalanceRaw, activeToken?.decimals ?? 18)} {liquiditySymbol}</span></div>
          <div className="amount-row"><input inputMode="decimal" placeholder="0.00" value={liquidityField === "TOKEN" ? liquidityAmount : liquidityAmounts.token} onChange={(event) => { setLiquidityField("TOKEN"); setLiquidityAmount(event.target.value.replace(/[^\d.]/g, "")); }} /><span className={`token-static ${liquiditySymbol.toLowerCase()}`}><span className={`token-icon ${liquiditySymbol.toLowerCase()}`}>{liquiditySymbol === "USDC" ? "$" : "O"}</span> {liquiditySymbol}</span></div>
        </div>
        <div className="pool-ratio"><span>Pool ratio</span><strong>{pool ? `${formatTokenAmount(pool.reserveToken, activeToken?.decimals ?? 18)} ${liquiditySymbol} / ${formatTokenAmount(pool.reserveEth, 18)} ETH` : "Connect and load pool"}</strong></div>
        {liquidityAmount && <div className="swap-preview">
          <div><span>Estimated LP shares</span><strong>{depositPreview ? formatTokenAmount(depositPreview.shares, 18, 8) : "—"}</strong></div>
          <div><span>Minimum LP shares</span><strong>{depositPreview && slippageBps !== null ? formatTokenAmount(depositPreview.minimumShares, 18, 8) : "—"}</strong></div>
          <div><span>Estimated pool ownership after deposit</span><strong>{depositPreview ? `${formatTokenAmount(depositPreview.ownershipBps, 2, 2)}%` : "—"}</strong></div>
          {depositExceedsBalance && <div className="liquidity-balance-warning" role="status"><span>Insufficient balance for this deposit.</span></div>}
        </div>}
        <Notice notice={notice} clear={() => setNotice(null)} />
        <button className="swap-button" disabled={Boolean(!account || !networkMatches || !configured || !depositPreview || depositPreview.minimumShares <= 0n || !slippageBps || depositExceedsBalance || loading)} onClick={addLiquidity}>
          {loading === "add-liquidity" ? <LoaderCircle size={17} className="spin" /> : null}{!account ? "Connect wallet" : loading === "add-liquidity" ? "Confirming deposit…" : "Add liquidity"}
        </button>
      </div>
      <div className="swap-card liquidity-position">
        <div className="card-heading"><div><span className="section-kicker">YOUR POSITION</span><h2>Liquidity shares</h2></div><span className="token-icon dct"><Activity size={13} /></span></div>
        <div className="position-stat"><span>Your LP shares</span><strong>{formatTokenAmount(lpBalance, 18, 8)}</strong></div>
        <div className="position-stat"><span>Pool ownership</span><strong><span className="ownership-ring" style={{ "--ownership": `${lpShare * 3.6}deg` }} /><AnimatedNumber value={`${lpShare.toFixed(4)}%`} decimals={4} /></strong></div>
        <div className="position-stat"><span>ETH reserve</span><strong>{pool ? `${formatTokenAmount(pool.reserveEth, 18)} ETH` : "—"}</strong></div>
        <div className="position-stat"><span>{liquiditySymbol} reserve</span><strong>{pool ? `${formatTokenAmount(pool.reserveToken, activeToken?.decimals ?? 18)} ${liquiditySymbol}` : "—"}</strong></div>
        {withdrawalPreview && <div className="swap-preview">
          <div><span>Estimated ETH returned</span><strong>{formatTokenAmount(withdrawalPreview.eth, 18)} ETH</strong></div>
          <div><span>Estimated {liquiditySymbol} returned</span><strong>{formatTokenAmount(withdrawalPreview.token, activeToken?.decimals ?? 18)} {liquiditySymbol}</strong></div>
        </div>}
        <div className="remove-control"><label htmlFor="withdraw-percent">Withdraw position</label><div className="remove-row"><select id="withdraw-percent" value={removePercent} onChange={(event) => setRemovePercent(event.target.value)}><option value="25">25%</option><option value="50">50%</option><option value="75">75%</option><option value="100">100%</option></select><button className="secondary-button" disabled={!account || !lpBalance || !withdrawalPreview || withdrawalPreview.eth === 0n || withdrawalPreview.token === 0n || Boolean(loading)} onClick={removeLiquidity}>{loading === "remove-liquidity" ? "Confirming…" : "Remove liquidity"}</button></div></div>
        <p className="disclaimer">Estimated withdrawals follow your proportional LP share. Final amounts are checked on-chain against your slippage setting.</p>
      </div>
    </section>;
  };

  const renderDashboard = () => <div className="dashboard-content">
    <div className="dashboard-heading"><div><span className="section-kicker">OVERVIEW</span><h2>Your Orbit dashboard</h2><p>Wallet and pool data read from the connected network.</p></div><button className="secondary-button" onClick={updateWalletData}><RefreshCw size={15} /> Refresh data</button></div>
    <div className="asset-grid">{["ETH", ...tokenConfigs.map((token) => token.symbol)].map((symbol) => <div className="asset-card" key={symbol}><span>{symbol} balance</span><strong>{account ? <AnimatedNumber value={getBalance(symbol)} decimals={symbol === "USDC" ? 5 : 5} /> : "—"}</strong><small>{symbol === "USDC" ? "Mock test token · 6 decimals" : symbol === "ORBT" ? "ORBIT test token" : networkName}</small></div>)}</div>
    <div className="dashboard-lower">
      <div className="swap-card"><div className="card-heading"><div><span className="section-kicker">AVAILABLE MARKETS</span><h2>Liquidity pools</h2></div><button className="text-button" onClick={() => setPage("liquidity")}>Manage <ArrowUpRight size={14} /></button></div>
        <div className="market-list">{tokenConfigs.map((token) => <div className="market-row" key={token.symbol}><span className={`token-icon ${token.symbol.toLowerCase()}`}>{token.symbol === "USDC" ? "$" : "O"}</span><div className="market-name"><strong>ETH / {token.symbol}</strong><small>0.30% swap fee</small></div><div className="market-reserves"><strong>{formatTokenAmount(poolStates[token.symbol]?.reserveEth ?? 0n, 18)} ETH</strong><small>{formatTokenAmount(poolStates[token.symbol]?.reserveToken ?? 0n, token.decimals)} {token.symbol}</small></div><button className="icon-button" aria-label={`Swap ETH and ${token.symbol}`} onClick={() => { setInputSymbol("ETH"); setOutputSymbol(token.symbol); setPage("swap"); }}><ArrowUpRight size={15} /></button></div>)}</div>
      </div>
      <div className="swap-card quick-actions"><div className="card-heading"><div><span className="section-kicker">GET STARTED</span><h2>Quick actions</h2></div></div>
        <button onClick={() => setPage("swap")}><span className="action-icon"><ArrowLeftRight size={16} /></span><span><strong>Swap tokens</strong><small>Trade through the ORBIT pools</small></span><ArrowUpRight size={15} /></button>
        <button onClick={() => setPage("liquidity")}><span className="action-icon"><Plus size={16} /></span><span><strong>Add liquidity</strong><small>Deposit assets and receive LP shares</small></span><ArrowUpRight size={15} /></button>
        <button onClick={() => setPage("activity")}><span className="action-icon"><Clock3 size={16} /></span><span><strong>View activity</strong><small>Read events emitted by the contracts</small></span><ArrowUpRight size={15} /></button>
        <button onClick={() => setPage("analytics")}><span className="action-icon"><BarChart3 size={16} /></span><span><strong>Market analytics</strong><small>Explore verified pool history</small></span><ArrowUpRight size={15} /></button>
      </div>
    </div>
    <p className="oracle-note"><ShieldCheck size={14} /> No USD totals are shown: this demo has no external price oracle.</p>
  </div>;

  const renderPortfolio = () => {
    const walletAnalytics = calculateWalletAnalytics(activity, tokenConfigs, feeBps ?? 0n);
    return <div className="dashboard-content">
    <div className="dashboard-heading"><div><span className="section-kicker">WALLET ASSETS</span><h2>Portfolio</h2><p>Token quantities and LP shares from your wallet and contracts. No estimated USD value.</p></div></div>
    {!account ? <EmptyState title="Connect a wallet" text="Connect MetaMask to read your token balances and LP positions." /> : <>
      <div className="asset-grid">{["ETH", ...tokenConfigs.map((token) => token.symbol)].map((symbol) => <div className="asset-card" key={symbol}><span>{symbol}</span><strong><AnimatedNumber value={getBalance(symbol)} decimals={5} /></strong><small>{symbol === "USDC" ? "Mock token · testnet only" : symbol === "ORBT" ? "ORBIT Token" : "Native network asset"}</small></div>)}</div>
      <section className="swap-card portfolio-analytics">
        <div className="card-heading"><div><span className="section-kicker">CONNECTED WALLET</span><h2>Portfolio analytics</h2></div><BarChart3 size={17} /></div>
        <p className="portfolio-analytics-note">Wallet-scoped, timestamped contract activity. Volumes and fee estimates remain in their input-token units; no USD valuation is available.</p>
        <div className="activity-stats">
          <div className="asset-card"><span>Confirmed transactions</span><strong>{activityLoading ? "—" : walletAnalytics.summary.transactionCount}</strong></div>
          <div className="asset-card"><span>Swap events</span><strong>{activityLoading ? "—" : walletAnalytics.summary.swapCount}</strong></div>
          <div className="asset-card"><span>Liquidity additions</span><strong>{activityLoading ? "—" : walletAnalytics.summary.liquidityAddedCount}</strong></div>
          <div className="asset-card"><span>Liquidity withdrawals</span><strong>{activityLoading ? "—" : walletAnalytics.summary.liquidityRemovedCount}</strong></div>
        </div>
        {activityLoading ? <EmptyState title="Loading wallet analytics…" text="Reading confirmed wallet events from the configured chain." loading /> : <>
          <div className="analytics-volume-totals portfolio-volume-totals">
            <strong>Wallet swap volume and estimated fee portion</strong>
            {!walletAnalytics.summary.volumeByToken.length ? <span>No confirmed wallet swaps are available.</span> : walletAnalytics.summary.volumeByToken.map((item) => {
              const fees = walletAnalytics.summary.feesByToken.find((fee) => fee.token.address.toLowerCase() === item.token.address.toLowerCase())?.amount ?? 0n;
              return <span key={item.token.symbol}>{formatAnalyticsVolume(item.amount, item.token)} volume · {feeBps === null ? "fee estimate unavailable" : `${formatAnalyticsVolume(fees, item.token)} estimated fee`}</span>;
            })}
          </div>
          <div className="analytics-grid portfolio-chart-grid">
            <DailyCountChart days={walletAnalytics.days} field="swaps" title="Your daily swaps" />
            <DailyLiquidityChart days={walletAnalytics.days} />
          </div>
          {walletAnalytics.summary.volumeByToken.length > 0 && <div className="analytics-grid volume-grid">
            {walletAnalytics.summary.volumeByToken.map(({ token }) => {
              const values = walletAnalytics.days.map((day) => ({
                date: day.date,
                amount: day.volumeByToken.find((item) => item.token.address.toLowerCase() === token.address.toLowerCase())?.amount ?? 0n
              }));
              return <DailyVolumeChart key={token.symbol} token={token} values={values} />;
            })}
          </div>}
        </>}
      </section>
      <div className="swap-card portfolio-positions"><div className="card-heading"><div><span className="section-kicker">LIQUIDITY POSITIONS</span><h2>Your LP shares</h2></div></div>
        {tokenConfigs.map((token) => {
          const lpBalance = lpBalances[token.symbol] ?? 0n;
          const pool = poolStates[token.symbol];
          const shareBps = pool?.totalLiquidity ? lpBalance * 10_000n / pool.totalLiquidity : 0n;
          const withdrawal = pool?.totalLiquidity && lpBalance
            ? estimateLiquidityWithdrawal(lpBalance, pool)
            : null;
          return <div className="position-row" key={token.symbol}>
            <span className={`token-icon ${token.symbol.toLowerCase()}`}>{token.symbol === "USDC" ? "$" : "O"}</span>
            <div><strong>ETH / {token.symbol}</strong>
              <small>{formatTokenAmount(lpBalance, 18, 8)} LP · {formatTokenAmount(shareBps, 2, 2)}% ownership</small>
              <small>{withdrawal ? `Estimated withdrawal: ${formatTokenAmount(withdrawal.eth, 18)} ETH + ${formatTokenAmount(withdrawal.token, token.decimals)} ${token.symbol}` : "No withdrawable LP position"}</small>
            </div>
            <button className="secondary-button" onClick={() => { setLiquiditySymbol(token.symbol); setPage("liquidity"); }}>Manage</button>
          </div>;
        })}
      </div>
    </>}
  </div>;
  };

  const renderActivity = () => {
    const now = Math.floor(Date.now() / 1000);
    const rangeDays = activityDateFilter === "all" ? null : Number(activityDateFilter);
    const cutoff = rangeDays === null ? 0 : now - rangeDays * 24 * 60 * 60;
    const search = activitySearch.trim().toLowerCase();
    const matchingActivity = activity.filter((item) => {
      if (activityTypeFilter !== "all" && item.type !== activityTypeFilter) return false;
      if (item.timestamp < cutoff) return false;
      const addresses = item.type === "Swap"
        ? [item.tokenInAddress, item.tokenOutAddress]
        : [item.token0, item.token1];
      const symbols = addresses.map(getTokenSymbol);
      if (activityPairFilter !== "all" && !symbols.includes(activityPairFilter)) return false;
      const haystack = [item.hash, item.wallet, item.type, ...symbols].join(" ").toLowerCase();
      return !search || haystack.includes(search);
    });
    matchingActivity.sort((a, b) => activitySort === "newest"
      ? b.blockNumber - a.blockNumber || b.logIndex - a.logIndex
      : a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
    const pageSize = 10;
    const pageCount = Math.max(1, Math.ceil(matchingActivity.length / pageSize));
    const pageItems = matchingActivity.slice(activityPage * pageSize, (activityPage + 1) * pageSize);
    const transactionCount = new Set(activity.map((item) => item.hash)).size;
    const exportFilteredActivity = () => {
      try {
        const blob = new Blob([buildActivityCsv(matchingActivity, tokenConfigs)], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `orbit-activity-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 0);
      } catch (error) {
        console.error("Could not export filtered activity.", error);
        setNotice({ type: "error", text: "Could not create the activity CSV in this browser." });
      }
    };

    return <div className="dashboard-content" aria-busy={activityLoading}>
      <div className="dashboard-heading">
        <div><span className="section-kicker">CONTRACT EVENTS</span><h2>Activity</h2><p>Confirmed transactions decoded from the connected wallet’s on-chain events.</p></div>
        <div className="activity-header-actions">
          <button className="secondary-button" disabled={activityLoading} onClick={async () => {
            if (!dex || !account) return;
            setActivityLoading(true);
            try {
              setActivity(await readActivity(dex, account, Number(deployment.deploymentBlock || 0), deployment.explorerUrl || ""));
              setActivityPage(0);
            } catch (error) {
              console.error("Activity refresh failed.", error);
              setNotice({ type: "error", text: getTransactionErrorMessage(error) });
            } finally {
              setActivityLoading(false);
            }
          }}><RefreshCw size={15} /> {activityLoading ? "Refreshing…" : "Refresh"}</button>
          <button className="secondary-button" disabled={activityLoading || !matchingActivity.length} onClick={exportFilteredActivity}>Export filtered CSV</button>
        </div>
      </div>
      {!account ? <EmptyState title="Connect a wallet" text="Activity is filtered to the connected wallet address." /> : <>
        <div className="activity-stats">
          <div className="asset-card"><span>Transactions</span><strong>{transactionCount}</strong></div>
          <div className="asset-card"><span>Swaps</span><strong>{activity.filter((item) => item.type === "Swap").length}</strong></div>
          <div className="asset-card"><span>Liquidity additions</span><strong>{activity.filter((item) => item.type === "Liquidity added").length}</strong></div>
          <div className="asset-card"><span>Liquidity removals</span><strong>{activity.filter((item) => item.type === "Liquidity removed").length}</strong></div>
        </div>
        <div className="activity-toolbar">
          <select aria-label="Filter by transaction type" value={activityTypeFilter} onChange={(event) => { setActivityTypeFilter(event.target.value); setActivityPage(0); }}>
            <option value="all">All activity</option><option value="Swap">Swaps</option><option value="Liquidity added">Liquidity added</option><option value="Liquidity removed">Liquidity removed</option>
          </select>
          <select aria-label="Filter by token pair" value={activityPairFilter} onChange={(event) => { setActivityPairFilter(event.target.value); setActivityPage(0); }}>
            <option value="all">All pairs</option>{tokenConfigs.map((token) => <option key={token.symbol} value={token.symbol}>ETH / {token.symbol}</option>)}
          </select>
          <select aria-label="Filter by date range" value={activityDateFilter} onChange={(event) => { setActivityDateFilter(event.target.value); setActivityPage(0); }}>
            <option value="all">All dates</option><option value="1">24 hours</option><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option>
          </select>
          <select aria-label="Sort activity" value={activitySort} onChange={(event) => { setActivitySort(event.target.value); setActivityPage(0); }}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
          </select>
          <input type="search" aria-label="Search transaction activity" placeholder="Search wallet or transaction hash" value={activitySearch} onChange={(event) => { setActivitySearch(event.target.value); setActivityPage(0); }} />
        </div>
        {activityLoading ? <EmptyState title="Loading events…" text="Reading confirmed events in bounded block ranges." loading /> : !matchingActivity.length ? <EmptyState title="No activity found" text="No confirmed on-chain events match these filters." /> : <>
          <div className="activity-table-wrap">
            <table className="activity-table">
              <thead><tr><th>Type</th><th>Assets</th><th>Wallet</th><th>Date</th><th>Status</th><th>Transaction</th><th /></tr></thead>
              <tbody>{pageItems.map((item) => {
                const detail = item.type === "Swap"
                  ? `${activityAmount(item.amountIn, item.tokenInAddress)} → ${activityAmount(item.amountOut, item.tokenOutAddress)}`
                  : `${activityAmount(item.amount0, item.token0)} + ${activityAmount(item.amount1, item.token1)}`;
                return <tr key={`${item.hash}-${item.logIndex}`}>
                  <td>{item.type}</td><td>{detail}</td><td>{shortAddress(item.wallet)}</td>
                  <td>{new Date(item.timestamp * 1000).toLocaleString()}</td><td><span className="confirmed-status">Confirmed</span></td>
                  <td><code>{shortAddress(item.hash)}</code></td>
                  <td><button className="text-button" onClick={() => openActivityDetails(item)}>Details</button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          <div className="activity-pagination"><span>{matchingActivity.length} matching events</span><div>
            <button className="secondary-button" disabled={activityPage <= 0} onClick={() => setActivityPage(activityPage - 1)}>Previous</button>
            <span>Page {activityPage + 1} of {pageCount}</span>
            <button className="secondary-button" disabled={activityPage + 1 >= pageCount} onClick={() => setActivityPage(activityPage + 1)}>Next</button>
          </div></div>
        </>}
      </>}
      <Notice notice={notice} clear={() => setNotice(null)} />
      {selectedActivity && <ActivityDetailsModal
        item={selectedActivity}
        details={activityTransaction}
        loading={activityDetailsLoading}
        networkName={networkName}
        contractAddress={deployment.dexAddress}
        onClose={() => setSelectedActivity(null)}
        onCopy={copyActivityValue}
        activityAmount={activityAmount}
      />}
    </div>;
  };

  const renderAnalytics = () => {
    const rangeStart = getAnalyticsRangeStart(analyticsRange);
    const sourceDays = analyticsPairFilter === "all"
      ? analyticsData?.days
      : analyticsData?.daysByPair?.[analyticsPairFilter];
    const days = sourceDays?.filter((day) => day.timestamp >= rangeStart) ?? [];
    const visiblePairs = analyticsData?.pairs.filter((pair) =>
      analyticsPairFilter === "all" || pair.symbol === analyticsPairFilter
    ) ?? [];
    const swapsInRange = days.reduce((total, day) => total + day.swaps, 0);
    const liquidityEventsInRange = days.reduce((total, day) => total + day.liquidityAdded + day.liquidityRemoved, 0);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const liveMarketRows = visiblePairs.map((pair, index) => {
      const token = tokenFor(pair.symbol);
      const currentRate = calculatePoolExchangeRate(pair.reserveEth, pair.reserveToken, token.decimals);
      const volumeByToken = new Map();
      let swaps24h = 0;
      const pairAddresses = new Set([ETH_ADDRESS.toLowerCase(), token.address.toLowerCase()]);
      for (const event of analyticsData.events) {
        if (event.type !== "Swap" || event.timestamp < nowSeconds - 24 * 60 * 60) continue;
        const inputAddress = event.tokenInAddress.toLowerCase();
        const outputAddress = event.tokenOutAddress.toLowerCase();
        if (!pairAddresses.has(inputAddress) || !pairAddresses.has(outputAddress)) continue;
        volumeByToken.set(inputAddress, (volumeByToken.get(inputAddress) ?? 0n) + event.amountIn);
        swaps24h += 1;
      }
      const volume = ["ETH", token.symbol].map((symbol) => {
        const volumeToken = tokenFor(symbol);
        return { token: volumeToken, amount: volumeByToken.get(volumeToken.address.toLowerCase()) ?? 0n };
      }).filter((item) => item.amount > 0n);
      return {
        pair,
        token,
        currentRate,
        change1h: calculateRateChangeBps(pair.rateEvents, currentRate, 60 * 60, nowSeconds),
        change1d: calculateRateChangeBps(pair.rateEvents, currentRate, 24 * 60 * 60, nowSeconds),
        volume,
        swaps24h,
        rank: index + 1
      };
    }) ?? [];

    return <div className="dashboard-content analytics-content">
      <div className="dashboard-heading">
        <div><span className="section-kicker">VERIFIABLE CHAIN DATA</span><h2>Market analytics</h2><p>Derived from ORBIT contract events and current pool state. No USD values are estimated.</p></div>
        <button className="secondary-button" disabled={!dex || analyticsLoading} onClick={() => setAnalyticsRefreshKey((key) => key + 1)}><RefreshCw size={15} /> {analyticsLoading ? "Refreshing…" : "Refresh"}</button>
      </div>
      <div className="analytics-filters">
        <div className="analytics-range" role="group" aria-label="Analytics time range">
          {[["1", "24H"], ["7", "7D"], ["30", "30D"], ["90", "90D"], ["all", "All history"]].map(([value, label]) =>
            <button key={value} className={analyticsRange === value ? "selected" : ""} aria-pressed={analyticsRange === value} onClick={() => setAnalyticsRange(value)}>{label}</button>
          )}
        </div>
        <label className="analytics-pair-filter"><span>Token pair</span><select aria-label="Filter analytics by token pair" value={analyticsPairFilter} onChange={(event) => setAnalyticsPairFilter(event.target.value)}>
          <option value="all">All pairs</option>{tokenConfigs.map((token) => <option key={token.symbol} value={token.symbol}>ETH / {token.symbol}</option>)}
        </select></label>
      </div>
      {analyticsError && <div className="notice error" role="alert"><X size={15} /><span>{analyticsError}</span></div>}
      {analyticsLoading && !analyticsData ? <EmptyState title="Loading on-chain analytics…" text="Reading confirmed swap and liquidity events in bounded block ranges." loading /> : !analyticsData ? <EmptyState title="Analytics unavailable" text={networkMatches ? "Refresh to retry the on-chain event query." : `Switch to ${deployment.networkName || "the configured network"} to read this deployment.`} /> : <>
        <div className="analytics-stats">
          <div className="asset-card"><span>Swaps in range</span><strong>{swapsInRange}</strong></div>
          <div className="asset-card"><span>Liquidity events in range</span><strong>{liquidityEventsInRange}</strong></div>
          <div className="asset-card"><span>Liquidity providers (all pools)</span><strong>{analyticsData.summary.liquidityProviderCount}</strong><small>Unique addresses observed since deployment</small></div>
          <div className="asset-card"><span>On-chain swap fee</span><strong>{formatTokenAmount(analyticsData.summary.feeBps, 2, 2)}%</strong><small>Read from the deployed contract</small></div>
        </div>
        <section className="swap-card live-market-card">
          <div className="card-heading">
            <div><span className="section-kicker">LIVE LOCAL MARKETS</span><h3>Pool market overview</h3></div>
            <div className="live-market-status">
              <span className="live-tag"><span className="status-dot" /> LIVE · RPC</span>
              <small>{analyticsLastUpdated ? `Synced ${new Date(analyticsLastUpdated).toLocaleTimeString()}` : "Waiting for first sync"}</small>
            </div>
          </div>
          <p className="live-market-note">Automatically checks the connected local chain every 15 seconds. Rates and volume come only from the ORBIT pools; no USD prices, external listings, or FDV are available.</p>
          <div className="live-market-table-wrap">
            <table className="live-market-table">
              <thead><tr><th>#</th><th>Market</th><th>Pool rate</th><th>1H</th><th>1D</th><th>24H input volume</th><th>Swaps</th><th>Rate trend</th></tr></thead>
              <tbody>{liveMarketRows.map((row) => <tr key={row.pair.symbol}>
                <td>{row.rank}</td>
                <td><div className="live-market-name"><span className={`token-icon ${row.token.symbol.toLowerCase()}`}>{row.token.symbol === "USDC" ? "$" : "O"}</span><span><strong>ETH / {row.token.symbol}</strong><small>{row.token.name}</small></span></div></td>
                <td><strong>{row.currentRate === null ? "No active liquidity" : `${formatAnalyticsRate(row.currentRate)} ${row.token.symbol}/ETH`}</strong></td>
                <td><MarketChange value={row.change1h} /></td>
                <td><MarketChange value={row.change1d} /></td>
                <td><div className="live-volume-cell">{row.volume.length ? row.volume.map((item) => <span key={item.token.symbol}>{formatAnalyticsVolume(item.amount, item.token)}</span>) : <span>—</span>}</div></td>
                <td>{row.swaps24h}</td>
                <td><MarketSparkline points={row.pair.rateEvents} label={`ETH/${row.token.symbol}`} /></td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>
        <div className="analytics-grid">
          <DailyCountChart days={days} field="swaps" title="Daily swaps" />
          <DailyLiquidityChart days={days} />
        </div>
        <div className="analytics-grid volume-grid">
          {(analyticsPairFilter === "all"
            ? ["ETH", ...tokenConfigs.map((token) => token.symbol)]
            : ["ETH", analyticsPairFilter]).map((symbol) => {
            const token = tokenFor(symbol);
            const values = days.map((day) => ({
              date: day.date,
              amount: day.volumeByToken.find((item) => item.token.symbol === symbol)?.amount ?? 0n
            }));
            return <DailyVolumeChart key={symbol} token={token} values={values} />;
          })}
        </div>
        <div className="analytics-pools">
          {visiblePairs.map((pair) => {
            const token = tokenFor(pair.symbol);
            const rates = pair.historicalRates.filter((point) => point.timestamp >= rangeStart);
            const reserves = pair.historicalReserves.filter((point) => point.timestamp >= rangeStart);
            const currentRate = calculatePoolExchangeRate(pair.reserveEth, pair.reserveToken, token.decimals);
            return <section className="swap-card analytics-pool" key={pair.symbol}>
              <div className="card-heading"><div><span className="section-kicker">ETH / {pair.symbol}</span><h3>Pool analytics</h3></div><span className="live-tag"><span className="status-dot" /> ON-CHAIN</span></div>
              <div className="analytics-pool-stats">
                <div><span>Current ETH reserve</span><strong>{formatTokenAmount(pair.reserveEth, 18)} ETH</strong></div>
                <div><span>Current {pair.symbol} reserve</span><strong>{formatTokenAmount(pair.reserveToken, token.decimals)} {pair.symbol}</strong></div>
                <div><span>LP shares</span><strong>{formatTokenAmount(pair.totalLiquidity, 18)}</strong></div>
                <div><span>Swaps since deployment</span><strong>{pair.swapCount}</strong></div>
                <div><span>Current exchange rate</span><strong>{currentRate === null ? "No active liquidity" : `${formatAnalyticsRate(currentRate)} ${pair.symbol}/ETH`}</strong></div>
                <div><span>Price impact (avg / max)</span><strong>{pair.averagePriceImpactBps === null ? (pair.swapCount ? "Unavailable" : "No swap history") : `${formatTokenAmount(pair.averagePriceImpactBps, 2, 2)}% / ${formatTokenAmount(pair.maxPriceImpactBps, 2, 2)}%`}</strong></div>
              </div>
              <div className="analytics-volume-totals">
                <strong>Lifetime input volume and estimated retained fee portion</strong>
                {!pair.volumeByToken.length ? <span>No swaps observed for this pair.</span> : pair.volumeByToken.map((item) => {
                  const fees = pair.feesByToken.find((fee) => fee.token.symbol === item.token.symbol)?.amount ?? 0n;
                  return <span key={item.token.symbol}>{formatAnalyticsVolume(item.amount, item.token)} volume · {formatAnalyticsVolume(fees, item.token)} estimated fee retained</span>;
                })}
                <small className="analytics-fee-note">Fee values are calculated from swap inputs and the configured fee rate; the contract does not report a separate treasury collection.</small>
              </div>
              <div className="analytics-charts">
                <RateHistoryChart points={rates} token={token} />
                <ReserveHistoryChart points={reserves} token={token} />
              </div>
            </section>;
          })}
        </div>
        <p className="disclaimer">Price impact compares swap output with the reconstructed pre-swap reserve-ratio spot output. Fee portions are estimates, not separate treasury accounting. Analytics include events from this deployment block through the current RPC head; local-chain restarts and RPC history limits can leave gaps, and charts never substitute current values for missing history. Liquidity shares are internal contract balances, not transferable LP tokens.</p>
      </>}
    </div>;
  };

  const renderSettings = () => <div className="settings-grid">
    <div className="swap-card"><div className="card-heading"><div><span className="section-kicker">PREFERENCES</span><h2>Transaction settings</h2></div><Settings size={17} /></div>
      <div className="setting-field"><label htmlFor="slippage">Slippage tolerance</label><div className={`slippage-control ${Number(slippage) > 50 || Number(slippage) <= 0 ? "invalid" : ""}`}><input id="slippage" inputMode="decimal" value={slippage} onChange={(event) => setSlippage(event.target.value.replace(/[^\d.]/g, ""))} /><span>%</span>{["0.1", "0.5", "1.0"].map((item) => <button className={slippage === item ? "selected" : ""} key={item} onClick={() => setSlippage(item)}>{item}%</button>)}</div><small>Maximum 50%. The transaction reverts if the received amount falls below this tolerance.</small></div>
      <div className="setting-field"><label>Selected network</label><div className="read-only-field"><span className="status-dot" />{networkName} · chain {chainId ?? "—"}</div></div>
      <div className="setting-field"><label>Wallet</label><div className="read-only-field">{account ? shortAddress(account) : "Not connected"}{account && <button className="text-button" onClick={disconnectWallet}>Disconnect</button>}</div></div>
      <div className="setting-field"><label>Application</label><div className="read-only-field">ORBIT demo · AMM fee 0.30%</div><small>Testnet/local demo. No oracle, no fiat valuations, and no production audit.</small></div>
    </div>
    <div className="swap-card"><div className="card-heading"><div><span className="section-kicker">DEPLOYMENT</span><h2>Contract addresses</h2></div><ShieldCheck size={17} /></div>
      <AddressField label="ORBIT DEX" value={deployment.dexAddress} />
      <AddressField label="Limit-order escrow" value={deployment.limitOrderAddress} />
      <AddressField label="ORBT token" value={deployment.orbitAddress || deployment.tokenAddress} />
      <AddressField label="Mock USDC token" value={deployment.usdcAddress} />
    </div>
    <div className="swap-card demo-faucet-card">
      <div className="card-heading"><div><span className="section-kicker">HARDHAT LOCAL ONLY</span><h2>Mock USDC faucet</h2></div><span className="token-icon usdc">$</span></div>
      <p className="disclaimer">Mint 1,000 mock USDC for local testing. This uses the token’s existing owner-only mint function; it is not real USDC and is unavailable on other networks.</p>
      <div className="position-stat"><span>Token owner</span><strong>{usdcOwner ? shortAddress(usdcOwner) : "Unavailable"}</strong></div>
      <div className="position-stat"><span>Connected wallet</span><strong>{account && usdcOwner && account.toLowerCase() === usdcOwner.toLowerCase() ? "Faucet owner" : "Not token owner"}</strong></div>
      <button className="secondary-button" disabled={!account || !networkMatches || !usdcOwner || account.toLowerCase() !== usdcOwner.toLowerCase() || faucetLoading} onClick={requestMockUsdc}>
        {faucetLoading ? <><LoaderCircle size={15} className="spin" />Minting…</> : "Mint 1,000 mock USDC"}
      </button>
    </div>
  </div>;

  const renderAbout = () => <AboutLanding
    onSignIn={() => setPage("signin")}
    onCreateAccount={() => setPage("create-account")}
    onEnterApp={() => account ? setPage("dashboard") : setPage("signin")}
    connected={Boolean(account)}
  />;

  const renderPage = () => {
    if (!account) {
      if (page === "signin") return <WalletSignIn connected={false} onConnect={() => connectWallet(true)} onCreateAccount={() => setPage("create-account")} />;
      if (page === "create-account") return <CreateWalletAccount onSignIn={() => setPage("signin")} />;
      return renderAbout();
    }
    switch (page) {
      case "about": return renderAbout();
      case "signin": return <WalletSignIn connected onConnect={() => setPage("dashboard")} onCreateAccount={() => setPage("create-account")} />;
      case "create-account": return <CreateWalletAccount onSignIn={() => setPage("dashboard")} />;
      case "swap": return renderSwap();
      case "liquidity": return renderLiquidity();
      case "portfolio": return renderPortfolio();
      case "activity": return renderActivity();
      case "analytics": return renderAnalytics();
      case "settings": return renderSettings();
      default: return renderDashboard();
    }
  };

  return <main className="app-shell">
    <div className="ambient ambient-one" /><div className="ambient ambient-two" />
    <header className={`topbar ${topbarScrolled ? "scrolled" : ""}`}>
      <button className="brand" onClick={() => setPage("about")} aria-label="ORBIT home"><span className="brand-mark"><ArrowLeftRight size={19} strokeWidth={2.5} /></span><span>ORBIT<span className="brand-period">.</span></span></button>
      <nav className="nav-links" aria-label="Main navigation">{NAV_ITEMS.filter(({ id }) => account || id === "about").map(({ id, label, Icon }) => <motion.button key={id} className={`nav-link ${page === id ? "active" : ""}`} aria-current={page === id ? "page" : undefined} onClick={() => setPage(id)} whileHover={{ y: -1, color: "#f3f4f5" }} whileTap={{ scale: 0.97 }}>
        {label}
        {page === id && <motion.span className="nav-active-pill" layoutId="active-navigation" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
      </motion.button>)}</nav>
      <div className="top-actions">
        {account ? <>
          <button className={`network-pill ${networkMatches ? "online" : "offline"}`} onClick={!networkMatches ? switchNetwork : undefined} title={!networkMatches ? "Switch to the deployment network" : ""}><span className="status-dot" />{networkName}</button>
          <motion.button className="wallet-button connected" onClick={() => setPage("settings")} whileHover={{ y: -1 }} whileTap={{ scale: 0.97 }}><Wallet size={16} /><motion.span initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }}>{shortAddress(account)}</motion.span><ChevronDown size={14} /></motion.button>
          <button className="sign-out-button" onClick={disconnectWallet}><LogOut size={15} /><span>Sign out</span></button>
        </> : <>
          <motion.button className="header-sign-in" onClick={() => setPage("signin")} whileHover={{ y: -1 }} whileTap={{ scale: 0.97 }}>{loading === "wallet" ? <LoaderCircle size={15} className="spin" /> : <LogIn size={15} />}Sign in</motion.button>
          <button className="header-create-account" onClick={() => setPage("create-account")}><UserRoundPlus size={15} /><span>Create account</span></button>
        </>}
      </div>
    </header>
    {account && page !== "about" && page !== "signin" && page !== "create-account" && <section className="hero compact-hero">
      <div className="eyebrow"><span className="eyebrow-line" /> YOUR ASSETS. YOUR CONTROL. YOUR ORBIT.</div>
      <h1>Trade on your <span>terms.</span></h1>
      <p className="hero-copy">Wallet-signed swaps with optional escrow-based limit orders on the local chain.</p>
      <div className="hero-proof"><span><ShieldCheck size={15} /> Wallet-signed swaps</span><i /><span><Sparkles size={14} /> 0.30% pool fee</span></div>
    </section>}
    <section className="main-content">
      {notice && !["swap", "liquidity", "activity"].includes(page) && <Notice notice={notice} clear={() => setNotice(null)} />}
      <PageTransition pageKey={page}>
        {renderPage()}
      </PageTransition>
    </section>
    <footer className="footer"><span>ORBIT · Educational DEX</span><span className="footer-network"><span className="status-dot" />{networkName}</span><span>Test assets only · no price oracle</span></footer>
  </main>;
}

function Notice({ notice, clear }) {
  if (!notice) return null;
  const type = notice.type === "pending" ? "info" : notice.type;
  return <motion.div className={`notice ${type}`} role={type === "error" ? "alert" : "status"} aria-live={type === "error" ? "assertive" : "polite"} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
    {type === "success" ? <Check size={15} /> : type === "info" ? <LoaderCircle size={15} className={notice.type === "pending" ? "spin" : ""} /> : <X size={15} />}
    <span>{notice.text}{notice.hash && <small className="notice-hash">{notice.hash}</small>}{notice.explorerLink && <a className="notice-link" href={notice.explorerLink} target="_blank" rel="noreferrer">View transaction <ExternalLink size={12} /></a>}</span>
    <button aria-label="Dismiss message" onClick={clear}><X size={14} /></button>
  </motion.div>;
}

function SwapConfirmationModal({
  action,
  inputSymbol,
  outputSymbol,
  amount,
  expectedOutput,
  minimumOutput,
  exchangeRate,
  fee,
  slippage,
  gasEstimate,
  priceImpact,
  quoteRemainingSeconds,
  quoteIsExpired,
  loading,
  onCancel,
  onConfirm,
  onRefresh
}) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus();
    const handleKey = (event) => {
      if (event.key === "Escape" && !loading) onCancel();
      if (event.key === "Tab" && dialogRef.current) {
        const focusable = [...dialogRef.current.querySelectorAll("button, a, input, select, [tabindex]:not([tabindex='-1'])")].filter((element) => !element.disabled);
        if (!focusable.length) return;
        if (event.shiftKey && document.activeElement === focusable[0]) {
          event.preventDefault();
          focusable[focusable.length - 1].focus();
        } else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) {
          event.preventDefault();
          focusable[0].focus();
        }
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      previous?.focus?.();
    };
  }, [loading, onCancel]);
  return <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={(event) => {
    if (event.target === event.currentTarget && !loading) onCancel();
  }}>
    <motion.section ref={dialogRef} tabIndex="-1" className="history-modal confirmation-modal" role="dialog" aria-modal="true" aria-labelledby="swap-confirmation-title" variants={modalPop} initial="hidden" animate="visible" exit="exit">
      <div className="modal-heading">
        <div><span className="section-kicker">REVIEW TRANSACTION</span><h2 id="swap-confirmation-title">Confirm {action.toLowerCase()}</h2></div>
        <button className="icon-button" aria-label="Close swap confirmation" disabled={loading} onClick={onCancel}><X size={15} /></button>
      </div>
      <div className="confirmation-assets">
        <strong>{amount} {inputSymbol}</strong><ArrowDown size={16} /><strong>{expectedOutput || "—"} {outputSymbol}</strong>
      </div>
      <div className="confirmation-details">
        <div><span>Minimum received</span><strong>{minimumOutput} {outputSymbol}</strong></div>
        <div><span>Rate</span><strong>1 {inputSymbol} ≈ {exchangeRate} {outputSymbol}</strong></div>
        <div><span>Pool fee</span><strong>{fee}</strong></div>
        <div><span>Slippage tolerance</span><strong>{slippage}%</strong></div>
        <div><span>Price impact</span><strong>{priceImpact}</strong></div>
        <div><span>Estimated network fee</span><strong>{gasEstimate ? `~${gasEstimate} ETH` : "Unavailable"}</strong></div>
        <div><span>Quote validity</span><strong>{quoteIsExpired ? "Expired" : `${quoteRemainingSeconds}s remaining`}</strong></div>
      </div>
      <p className="disclaimer">The quote can change before confirmation. The contract enforces your minimum received amount and transaction deadline.</p>
      <div className="confirmation-actions">
        <button className="secondary-button" disabled={loading} onClick={onCancel}>Cancel</button>
        {quoteIsExpired
          ? <button className="swap-button" disabled={loading} onClick={onRefresh}>Refresh quote</button>
          : <button className="swap-button" disabled={loading} onClick={onConfirm}>{loading ? "Waiting for wallet…" : `Confirm ${action.toLowerCase()} in MetaMask`}</button>}
      </div>
    </motion.section>
  </motion.div>;
}

function ActivityDetailsModal({
  item,
  details,
  loading,
  networkName,
  contractAddress,
  onClose,
  onCopy,
  activityAmount
}) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus();
    const handleKey = (event) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && dialogRef.current) {
        const focusable = [...dialogRef.current.querySelectorAll("button, a, input, select, [tabindex]:not([tabindex='-1'])")].filter((element) => !element.disabled);
        if (!focusable.length) return;
        if (event.shiftKey && document.activeElement === focusable[0]) {
          event.preventDefault();
          focusable[focusable.length - 1].focus();
        } else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) {
          event.preventDefault();
          focusable[0].focus();
        }
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      previous?.focus?.();
    };
  }, [onClose]);
  const amounts = item.type === "Swap"
    ? `${activityAmount(item.amountIn, item.tokenInAddress)} → ${activityAmount(item.amountOut, item.tokenOutAddress)}`
    : `${activityAmount(item.amount0, item.token0)} + ${activityAmount(item.amount1, item.token1)}`;

  return <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <motion.section ref={dialogRef} tabIndex="-1" className="history-modal transaction-details-modal" role="dialog" aria-modal="true" aria-labelledby="activity-details-title" variants={modalPop} initial="hidden" animate="visible" exit="exit">
      <div className="modal-heading">
        <div><span className="section-kicker">ON-CHAIN RECEIPT</span><h2 id="activity-details-title">{item.type}</h2></div>
        <button className="icon-button" aria-label="Close transaction details" onClick={onClose}><X size={15} /></button>
      </div>
      <div className="transaction-detail-list">
        <div><span>Status</span><strong>{loading ? "Loading…" : details?.status || "Unknown"}</strong></div>
        <div><span>Assets</span><strong>{amounts}</strong></div>
        <div><span>Wallet</span><code>{details?.from || item.wallet}</code><button className="text-button" onClick={() => onCopy(details?.from || item.wallet)}>Copy</button></div>
        <div><span>Contract</span><code>{details?.to || contractAddress}</code></div>
        <div><span>Network</span><strong>{networkName}</strong></div>
        <div><span>Block and time</span><strong>{item.blockNumber} · {new Date(item.timestamp * 1000).toLocaleString()}</strong></div>
        <div><span>Gas used</span><strong>{details?.gasUsed?.toString() || "Unavailable"}</strong></div>
        <div><span>Gas price</span><strong>{details?.gasPrice ? `${formatUnits(details.gasPrice, 9)} Gwei` : "Unavailable"}</strong></div>
        <div><span>Transaction hash</span><code>{item.hash}</code><button className="text-button" onClick={() => onCopy(item.hash)}>Copy</button></div>
      </div>
      {item.explorerLink && <a className="explorer-action" href={item.explorerLink} target="_blank" rel="noreferrer">View on block explorer <ExternalLink size={14} /></a>}
      {loading && <p className="disclaimer">Loading transaction receipt details from the connected RPC…</p>}
    </motion.section>
  </motion.div>;
}

function DailyCountChart({ days, field, title }) {
  const visibleDays = days.slice(-30);
  const maximum = Math.max(1, ...visibleDays.map((day) => day[field]));
  if (!visibleDays.some((day) => day[field] > 0)) {
    return <div className="swap-card chart-card"><span className="section-kicker">EVENT HISTORY</span><h3>{title}</h3><EmptyState title="No swap events in this range" text="Only actual confirmed contract events are charted." /></div>;
  }
  return <section className="swap-card chart-card">
    <div className="card-heading"><div><span className="section-kicker">EVENT HISTORY</span><h3>{title}</h3></div><BarChart3 size={17} /></div>
    <div className="daily-bars" role="img" aria-label={`${title} based on confirmed contract events`}>
      {visibleDays.map((day) => {
        const height = Math.max(day[field] ? 4 : 0, day[field] * 100 / maximum);
        return <div className="daily-bar-column" key={day.date} title={`${day.date}: ${day[field]}`}>
          <div className="daily-bar-track"><span style={{ height: `${height}%` }} /></div>
          <small>{day.date.slice(5)}</small>
        </div>;
      })}
    </div>
    <p className="disclaimer">Each bar is one UTC day. Showing the latest 30 days with event data in the selected range.</p>
  </section>;
}

function DailyLiquidityChart({ days }) {
  const visibleDays = days.slice(-30);
  const maximum = Math.max(1, ...visibleDays.map((day) => day.liquidityAdded + day.liquidityRemoved));
  if (!visibleDays.some((day) => day.liquidityAdded + day.liquidityRemoved > 0)) {
    return <div className="swap-card chart-card"><span className="section-kicker">LP EVENTS</span><h3>Liquidity activity</h3><EmptyState title="No liquidity events in this range" text="No events are invented for empty history." /></div>;
  }
  return <section className="swap-card chart-card">
    <div className="card-heading"><div><span className="section-kicker">LP EVENTS</span><h3>Liquidity activity</h3></div><Plus size={17} /></div>
    <div className="daily-bars" role="img" aria-label="Daily liquidity additions and removals">
      {visibleDays.map((day) => {
        const total = day.liquidityAdded + day.liquidityRemoved;
        const height = Math.max(total ? 4 : 0, total * 100 / maximum);
        const addedPercent = total ? day.liquidityAdded * 100 / total : 0;
        return <div className="daily-bar-column" key={day.date} title={`${day.date}: ${day.liquidityAdded} added, ${day.liquidityRemoved} removed`}>
          <div className="daily-bar-track"><span className="liquidity-added-bar" style={{ height: `${height * addedPercent / 100}%` }} /><span className="liquidity-removed-bar" style={{ height: `${height * (100 - addedPercent) / 100}%` }} /></div>
          <small>{day.date.slice(5)}</small>
        </div>;
      })}
    </div>
    <div className="chart-legend"><span><i className="legend-added" />Added</span><span><i className="legend-removed" />Removed</span></div>
    <p className="disclaimer">Event counts only; pool reserves remain in their native token units and are not combined into USD.</p>
  </section>;
}

function DailyVolumeChart({ token, values }) {
  const visibleValues = values.slice(-30);
  const maximum = visibleValues.reduce((max, point) => point.amount > max ? point.amount : max, 0n);
  if (!token || maximum === 0n) {
    return <section className="swap-card chart-card volume-chart"><div className="card-heading"><div><span className="section-kicker">INPUT VOLUME</span><h3>{token?.symbol || "Token"} volume</h3></div></div><EmptyState title="No input volume in this range" text="Volumes are shown by token and are never mixed across assets." /></section>;
  }
  return <section className="swap-card chart-card volume-chart">
    <div className="card-heading"><div><span className="section-kicker">INPUT VOLUME</span><h3>{token.symbol} volume</h3></div></div>
    <div className="daily-bars" role="img" aria-label={`Daily ${token.symbol} swap input volume`}>
      {visibleValues.map((point) => {
        const height = point.amount ? Math.max(4, Number(point.amount * 10_000n / maximum) / 100) : 0;
        return <div className="daily-bar-column" key={point.date} title={`${point.date}: ${formatAnalyticsVolume(point.amount, token)}`}>
          <div className="daily-bar-track"><span style={{ height: `${height}%` }} /></div>
          <small>{point.date.slice(5)}</small>
        </div>;
      })}
    </div>
    <p className="disclaimer">Per-input-token volume from confirmed swap events. Showing up to 30 active days in range.</p>
  </section>;
}

function HistoryLineChart({ points, label, valueFor, formatValue, color }) {
  if (!points.length) {
    return <div className="history-chart"><strong>{label}</strong><p>No historical events are available in this range.</p></div>;
  }
  const values = points.map(valueFor);
  const minimum = values.reduce((min, value) => value < min ? value : min, values[0]);
  const maximum = values.reduce((max, value) => value > max ? value : max, values[0]);
  const coordinates = values.map((value, index) => {
    const x = points.length === 1 ? 280 : 16 + index * 568 / (points.length - 1);
    const relative = maximum === minimum ? 0.5 : Number((value - minimum) * 10_000n / (maximum - minimum)) / 10_000;
    const y = 132 - relative * 108;
    return `${x},${y}`;
  }).join(" ");
  const latest = points[points.length - 1];
  return <div className="history-chart">
    <div className="history-chart-heading"><strong>{label}</strong><span>{formatValue(latest)} · {latest.date}</span></div>
    <svg viewBox="0 0 600 150" role="img" aria-label={`${label} history`}>
      <line x1="16" y1="132" x2="584" y2="132" />
      {points.length === 1
        ? <circle cx="280" cy="78" r="4" fill={color} />
        : <polyline points={coordinates} fill="none" stroke={color} strokeWidth="2.5" />}
    </svg>
    <div className="history-chart-range"><span>{points[0].date}</span><span>{latest.date}</span></div>
    {points.length === 1 && <p className="disclaimer">One confirmed data point is available; a trend cannot be inferred yet.</p>}
  </div>;
}

function RateHistoryChart({ points, token }) {
  return <HistoryLineChart
    points={points}
    label={`${token.symbol} per ETH`}
    valueFor={(point) => point.rate}
    formatValue={(point) => `${formatAnalyticsRate(point.rate)} ${token.symbol}/ETH`}
    color="#a895ff"
  />;
}

function MarketChange({ value }) {
  if (value === null) return <span className="market-change unavailable">—</span>;
  const direction = value > 0n ? "up" : value < 0n ? "down" : "flat";
  const icon = value > 0n ? "▲" : value < 0n ? "▼" : "·";
  return <span className={`market-change ${direction}`}>{icon} {formatTokenAmount(value, 2, 2)}%</span>;
}

function MarketSparkline({ points, label }) {
  const visiblePoints = points.slice(-24);
  if (visiblePoints.length < 2) return <span className="market-sparkline-empty">No trend</span>;
  const values = visiblePoints.map((point) => point.rate);
  const minimum = values.reduce((min, value) => value < min ? value : min, values[0]);
  const maximum = values.reduce((max, value) => value > max ? value : max, values[0]);
  const coordinates = values.map((value, index) => {
    const x = index * 120 / (values.length - 1);
    const relative = maximum === minimum ? 0.5 : Number((value - minimum) * 10_000n / (maximum - minimum)) / 10_000;
    return `${x},${27 - relative * 20}`;
  }).join(" ");
  const color = values[values.length - 1] >= values[0] ? "#80d88b" : "#ec8c86";
  return <svg className="market-sparkline" viewBox="0 0 120 32" role="img" aria-label={`${label} recent rate trend`}>
    <polyline points={coordinates} fill="none" stroke={color} strokeWidth="2" />
  </svg>;
}

function ReserveHistoryChart({ points, token }) {
  return <div className="reserve-history">
    <HistoryLineChart points={points} label="ETH reserve" valueFor={(point) => point.reserveEth} formatValue={(point) => `${formatTokenAmount(point.reserveEth, 18, 4)} ETH`} color="#8fa3ff" />
    <HistoryLineChart points={points} label={`${token.symbol} reserve`} valueFor={(point) => point.reserveToken} formatValue={(point) => `${formatTokenAmount(point.reserveToken, token.decimals, 4)} ${token.symbol}`} color="#b4d987" />
  </div>;
}

function PoolCard({ token, state }) {
  return <div className="market-card">
    <div className="market-top"><div><span className="section-kicker">LIVE POOL</span><h3>ETH <span className="pair-slash">/</span> {token.symbol}</h3></div><span className="live-tag"><span className="status-dot" /> AMM</span></div>
    <div className="pool-stats"><div><span>ETH reserve</span><strong>{state ? <AnimatedNumber value={formatTokenAmount(state.reserveEth, 18, 3)} decimals={3} /> : <Skeleton width={58} />}</strong></div><div><span>{token.symbol} reserve</span><strong>{state ? <AnimatedNumber value={formatTokenAmount(state.reserveToken, token.decimals, token.decimals === 6 ? 0 : 0)} decimals={0} /> : <Skeleton width={58} />}</strong></div></div>
    <div className="pool-visual"><div className="pool-visual-label"><span>Total LP shares</span><span>{state ? <AnimatedNumber value={formatTokenAmount(state.totalLiquidity, 18, 5)} decimals={5} /> : <Skeleton width={48} />}</span></div><div className="balance-bar"><span style={{ width: state ? "54%" : "0%" }} /></div><div className="balance-key"><span>Reserve values are token units</span></div></div>
  </div>;
}

function EmptyState({ title, text, loading = false }) {
  return <div className="empty-state"><span className="empty-history-icon">{loading ? <LoaderCircle size={20} className="spin" /> : <Clock3 size={20} />}</span><strong>{title}</strong><p>{text}</p></div>;
}

function AboutLanding({ onSignIn, onCreateAccount, onEnterApp, connected }) {
  return <div className="about-page">
    <section className="landing-hero">
      <div className="landing-copy">
        <motion.div className="eyebrow" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}><span className="eyebrow-line" /> A DECENTRALIZED EXCHANGE</motion.div>
        <motion.h1 initial="hidden" animate="visible" variants={{ hidden: {}, visible: { transition: { staggerChildren: 0.08 } } }}>
          <motion.span className="hero-line" variants={{ hidden: { opacity: 0, y: 18 }, visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } } }}>Your assets.</motion.span>
          <motion.span className="hero-line accent" variants={{ hidden: { opacity: 0, y: 18 }, visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } } }}>Your control.</motion.span>
        </motion.h1>
        <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.24, duration: 0.25 }}>Standard swaps are signed by your wallet and execute through on-chain pools. Optional limit orders move the selected input into a cancellable escrow contract until they are filled or cancelled.</motion.p>
      </div>
      <motion.div className="hero-orbit" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.12, duration: 0.5 }}>
        <div className="orbit-ring orbit-ring-one"><span className="orbit-token orbit-eth">Ξ</span></div>
        <div className="orbit-ring orbit-ring-two"><span className="orbit-token orbit-orbt">O</span></div>
        <div className="orbit-core"><ShieldCheck size={24} /><span>ORBIT</span></div>
      </motion.div>
      <div className="landing-actions">
        <motion.button className="swap-button" onClick={onEnterApp} whileHover={{ y: -2, scale: 1.01 }} whileTap={{ scale: 0.97 }}>{connected ? "Enter the exchange" : "Sign in with wallet"}<ArrowUpRight size={16} /></motion.button>
        {!connected && <button className="secondary-button" onClick={onCreateAccount}><UserRoundPlus size={15} />Create account</button>}
      </div>
      {!connected && <button className="landing-signin-link" onClick={onSignIn}>Already have a wallet? Sign in</button>}
      <div className="hero-proof"><span><ShieldCheck size={15} /> Wallet-signed swaps</span><i /><span><Sparkles size={14} /> On-chain execution</span><i /><span>0.30% pool fee</span></div>
    </section>
    <section className="about-content">
      <div className="about-section-heading"><span className="section-kicker">ABOUT ORBIT</span><h2>DeFi, without the middleman.</h2><p>Connect a wallet to access token swaps, liquidity pools, portfolio balances, and confirmed transaction activity.</p></div>
      <Reveal className="about-feature-grid" stagger>
        <motion.article className="about-feature" variants={{ hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } }} whileHover={{ y: -5, boxShadow: "0 18px 44px rgba(168,149,255,.10)" }}><span className="action-icon"><ArrowLeftRight size={17} /></span><h3>Swap tokens</h3><p>Trade ETH against ORBT and educational Mock USDC pools using an on-chain automated market maker.</p></motion.article>
        <motion.article className="about-feature" variants={{ hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } }} whileHover={{ y: -5, boxShadow: "0 18px 44px rgba(168,149,255,.10)" }}><span className="action-icon"><Plus size={17} /></span><h3>Provide liquidity</h3><p>Add assets to a pool, receive tracked LP shares, and withdraw your proportional position.</p></motion.article>
        <motion.article className="about-feature" variants={{ hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } }} whileHover={{ y: -5, boxShadow: "0 18px 44px rgba(168,149,255,.10)" }}><span className="action-icon"><Activity size={17} /></span><h3>Verify activity</h3><p>Balances, quotes, and activity are read from the connected chain and emitted contract events.</p></motion.article>
      </Reveal>
      <div className="about-disclaimer"><ShieldCheck size={17} /><p><strong>Educational project, not a production exchange.</strong> Limit orders temporarily escrow their input funds in an unaudited local contract. ORBT and Mock USDC are test assets. No price oracle or USD valuation is provided. Never use real funds with the local demo.</p></div>
    </section>
  </div>;
}

function WalletSignIn({ connected, onConnect, onCreateAccount }) {
  return <section className="account-page">
    <div className="account-card">
      <span className="welcome-icon"><Wallet size={22} /></span>
      <span className="section-kicker">WALLET SIGN IN</span>
      <h2>{connected ? "You’re connected." : "Welcome back."}</h2>
      <p>{connected ? "Your wallet is connected. Continue to your ORBIT dashboard." : "Use your wallet as your account. ORBIT does not ask for a password or store your private keys."}</p>
      <button className="swap-button" onClick={onConnect}>{connected ? "Continue to ORBIT" : "Connect MetaMask"}<ArrowUpRight size={16} /></button>
      <div className="account-security"><ShieldCheck size={14} /><span>MetaMask will ask you to approve the connection. A transaction signature is not needed to sign in.</span></div>
      {!connected && <button className="account-text-link" onClick={onCreateAccount}>New to wallets? Create an account</button>}
    </div>
  </section>;
}

function CreateWalletAccount({ onSignIn }) {
  return <section className="account-page">
    <div className="account-card create-account-card">
      <span className="welcome-icon"><UserRoundPlus size={22} /></span>
      <span className="section-kicker">CREATE YOUR ORBIT ACCOUNT</span>
      <h2>Your wallet is your account.</h2>
      <p>ORBIT is decentralized, so there is no central username or password. Create a wallet in MetaMask, then connect it to ORBIT.</p>
      <ol className="wallet-steps">
        <li><span>1</span><div><strong>Install MetaMask</strong><small>Use the official browser extension from metamask.io.</small></div></li>
        <li><span>2</span><div><strong>Create or import a wallet</strong><small>Complete setup inside MetaMask. Keep your recovery phrase private.</small></div></li>
        <li><span>3</span><div><strong>Connect to ORBIT</strong><small>Return here, choose Sign in, and approve the wallet connection.</small></div></li>
      </ol>
      <a className="metamask-link" href="https://metamask.io/download/" target="_blank" rel="noreferrer">Get MetaMask <ExternalLink size={13} /></a>
      <button className="swap-button" onClick={onSignIn}><Wallet size={16} />I have a wallet — sign in</button>
      <div className="account-security"><ShieldCheck size={14} /><span>Never share your seed phrase or private key with ORBIT or anyone else.</span></div>
    </div>
  </section>;
}

function AddressField({ label, value }) {
  const [copied, setCopied] = useState(false);
  const copyAddress = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_200);
    } catch (error) {
      console.error("Could not copy contract address.", error);
    }
  };
  return <div className="address-field"><label>{label}</label><code>{value || "Not deployed"}</code><motion.button className="text-button address-copy" onClick={copyAddress} whileTap={{ scale: 0.94 }}>{copied ? <><Check size={12} />Copied</> : "Copy"}</motion.button></div>;
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("ORBIT render failed", error, info);
  }

  render() {
    if (this.state.error) {
      return <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "32px", background: "#090c12", color: "#fff", fontFamily: "Inter, Arial, sans-serif" }}>
        <section style={{ maxWidth: "760px", width: "100%", border: "1px solid #302d4d", borderRadius: "18px", padding: "24px", background: "#12141e" }}>
          <h1 style={{ marginTop: 0 }}>ORBIT could not render</h1>
          <p>The wallet/browser injected a state that caused the interface to fail. Copy the details below and report them.</p>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#ffaaa9" }}>{String(this.state.error?.message || this.state.error)}</pre>
          <button type="button" onClick={() => window.location.reload()} style={{ border: 0, borderRadius: "10px", padding: "12px 16px", background: "#8b7cff", color: "#fff", fontWeight: 700 }}>Reload ORBIT</button>
        </section>
      </main>;
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
