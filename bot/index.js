/**
 * FlashArb Bot — Final Optimized Build + Dashboard Integration
 */

require("dotenv").config({ path: "./config/.env" });

// Start dashboard server first
require("../server");

const { ethers } = require("ethers");
const { getAllPrices, TOKENS } = require("./prices");
const { simulateTrade, DEX_ID } = require("./simulate");
const { calcLoanSize, calcExpectedProfit } = require("./sizing");
const { calcGasCostUSD } = require("./gas");
const { submitProtected } = require("./mev");
const { sendAlert } = require("./alerts");
const logger = require("./logger");
const CONTRACT_ABI = require("../artifacts/contracts/FlashArb.sol/FlashArb.json").abi;

const CONFIG = {
  RPC_URL:         process.env.ARB_RPC_URL,
  WS_URL:          process.env.ARB_WS_URL || process.env.ARB_RPC_URL,
  PRIVATE_KEY:     process.env.PRIVATE_KEY,
  CONTRACT_ADDRESS:process.env.CONTRACT_ADDRESS,
  MIN_PROFIT_USD:  parseFloat(process.env.MIN_PROFIT_USD || "1"),
  MIN_SPREAD_PCT:  0.05,
  GAS_LIMIT:       600_000,
  MEV_PROTECTION:  process.env.MEV_PROTECTION !== "false",
  LOOP_DELAY_MS:   50,
  RPC_TIMEOUT_MS:  2000,
};

const TOKEN_DECIMALS = { WETH:18, USDC:6, USDT:6, WBTC:8, ARB:18 };

const PAIR_TOKENS = {
  "WETH/USDC": { tokenIn: TOKENS.WETH, tokenOut: TOKENS.USDC, inSym: "WETH" },
  "WETH/USDT": { tokenIn: TOKENS.WETH, tokenOut: TOKENS.USDT, inSym: "WETH" },
  "WBTC/WETH": { tokenIn: TOKENS.WBTC, tokenOut: TOKENS.WETH, inSym: "WBTC" },
  "ARB/USDC":  { tokenIn: TOKENS.ARB,  tokenOut: TOKENS.USDC, inSym: "ARB"  },
};

let stats = {
  scans:0, opps:0, executed:0, failed:0,
  gasSkipped:0, missed:0,
  totalProfitUSD:0, totalGasUSD:0,
  startTime:Date.now(), lastBlock:0,
};

let latency = { lastFetch:0, lastExec:0 };
let isExecuting = false;
let httpProvider, wallet, contract;

function initProviders() {
  httpProvider = new ethers.JsonRpcProvider(CONFIG.RPC_URL);
  wallet       = new ethers.Wallet(CONFIG.PRIVATE_KEY, httpProvider);
  contract     = new ethers.Contract(CONFIG.CONTRACT_ADDRESS, CONTRACT_ABI, wallet);
}

async function ensureProvider() {
  try {
    await withTimeout(httpProvider.getBlockNumber(), 3000);
  } catch {
    logger.warn("RPC lost — reconnecting...");
    initProviders();
    await sleep(2000);
  }
}

function withTimeout(promise, ms = CONFIG.RPC_TIMEOUT_MS) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`RPC timeout ${ms}ms`)), ms)
    )
  ]);
}

async function getGasPremium() {
  try {
    const feeData = await httpProvider.getFeeData();
    const gwei = parseFloat(ethers.formatUnits(feeData.gasPrice || 0n, "gwei"));
    if (gwei < 0.2) return 5;
    if (gwei < 0.3) return 10;
    return 15;
  } catch { return 10; }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function parseLoanAmount(amount, sym) {
  return ethers.parseUnits(amount.toString(), TOKEN_DECIMALS[sym] || 18);
}

function calcMinProfitWei(netProfitUSD, price, sym) {
  const dec = TOKEN_DECIMALS[sym] || 18;
  const min = (netProfitUSD * 0.7) / price;
  return ethers.parseUnits(min.toFixed(dec > 8 ? 18 : 8), dec);
}

// Push stats to dashboard
function syncDashboard() {
  if (global.updateStats) {
    global.updateStats({
      ...stats,
      lastFetchMs: latency.lastFetch,
      lastExecMs:  latency.lastExec,
      botRunning:  true,
    });
  }
}

async function execute(opp, loanETH, netProfit, gasUSD) {
  const tokens = PAIR_TOKENS[opp.pair];
  if (!tokens) return;
  const tStart = Date.now();

  try {
    const loanWei      = parseLoanAmount(loanETH, tokens.inSym);
    const minProfitWei = calcMinProfitWei(netProfit, opp.sellPrice, tokens.inSym);

    const txData = await withTimeout(contract.startArb.populateTransaction(
      tokens.tokenIn, loanWei,
      DEX_ID[opp.buyDex] ?? 0,
      DEX_ID[opp.sellDex] ?? 1,
      tokens.tokenOut, minProfitWei
    ));

    const [feeData, nonce] = await Promise.all([
      withTimeout(httpProvider.getFeeData()),
      withTimeout(httpProvider.getTransactionCount(wallet.address)),
    ]);

    const premium = await getGasPremium();
    const maxFee  = feeData.maxFeePerGas
      ? feeData.maxFeePerGas * BigInt(100 + premium) / BigInt(100)
      : feeData.gasPrice;
    const maxPrio = feeData.maxPriorityFeePerGas
      ? feeData.maxPriorityFeePerGas * BigInt(100 + premium) / BigInt(100)
      : feeData.gasPrice;

    const result = await submitProtected({
      ...txData, gasLimit: CONFIG.GAS_LIMIT,
      maxFeePerGas: maxFee, maxPriorityFeePerGas: maxPrio,
      nonce, chainId: 42161,
    }, wallet, httpProvider);

    if (!result.success) throw new Error(result.error || "Submission failed");

    const execMs = Date.now() - tStart;
    latency.lastExec = execMs;
    stats.executed++;
    stats.totalProfitUSD += netProfit;
    stats.totalGasUSD    += gasUSD;

    const trade = {
      time:    new Date().toISOString(),
      pair:    opp.pair,
      buyDex:  opp.buyDex,
      sellDex: opp.sellDex,
      loanETH,
      spreadPct: opp.spreadPct.toFixed(4),
      profit:  netProfit.toFixed(2),
      gas:     gasUSD.toFixed(4),
      net:     (netProfit - gasUSD).toFixed(2),
      hash:    result.hash,
      status:  "WIN",
      execMs,
    };

    if (global.pushTrade) global.pushTrade(trade);
    syncDashboard();

    const msg = `✅ +$${netProfit.toFixed(2)} | ${opp.pair} | exec:${execMs}ms | TX: ${result.hash}`;
    logger.info(msg);
    await sendAlert(msg);

  } catch (err) {
    stats.failed++;
    stats.totalGasUSD += gasUSD;

    const trade = {
      time:    new Date().toISOString(),
      pair:    opp.pair,
      buyDex:  opp.buyDex,
      sellDex: opp.sellDex,
      loanETH,
      spreadPct: opp.spreadPct.toFixed(4),
      profit:  "0.00",
      gas:     gasUSD.toFixed(4),
      net:     (-gasUSD).toFixed(4),
      hash:    "—",
      status:  "FAIL",
      execMs:  Date.now() - tStart,
    };

    if (global.pushTrade) global.pushTrade(trade);
    syncDashboard();

    const msg = `❌ FAILED | ${opp.pair} | $${netProfit.toFixed(2)} | ${err.message.slice(0, 80)}`;
    logger.error(msg);
    await sendAlert(msg);
  }
}

async function scan() {
  const t0 = Date.now();
  stats.scans++;

  try {
    await ensureProvider();

    const allPrices = await withTimeout(getAllPrices(httpProvider), CONFIG.RPC_TIMEOUT_MS * 3);
    latency.lastFetch = Date.now() - t0;

    // Push prices to dashboard
    if (global.pushPrice && allPrices.length) {
      const priceMap = {};
      allPrices.forEach(o => {
        if (!priceMap[o.pair]) priceMap[o.pair] = {};
        priceMap[o.pair][o.buyDex]  = o.buyPrice;
        priceMap[o.pair][o.sellDex] = o.sellPrice;
      });
      global.pushPrice(priceMap);
    }

    if (!allPrices.length) return null;

    for (const opp of allPrices.slice(0, 3)) {
      if (opp.buyDex === "Camelot" || opp.sellDex === "Camelot") continue;
      if (opp.spreadPct < CONFIG.MIN_SPREAD_PCT) continue;

      const loanETH = calcLoanSize(opp.spreadPct, opp.sellPrice);
      const { gasUSD, gasPriceGwei } = await withTimeout(
        calcGasCostUSD(httpProvider, opp.sellPrice)
      );
      const { netProfit } = calcExpectedProfit(loanETH, opp.spreadPct, opp.sellPrice, gasUSD);

      if (netProfit >= CONFIG.MIN_PROFIT_USD && isExecuting) {
        stats.missed++;
        continue;
      }

      if (netProfit < CONFIG.MIN_PROFIT_USD) continue;
      if (gasPriceGwei > 0.5) { stats.gasSkipped++; continue; }

      stats.opps++;
      logger.warn(`💰 ${opp.pair} | ${opp.buyDex}→${opp.sellDex} | net:$${netProfit.toFixed(2)} | fetch:${latency.lastFetch}ms`);

      const tokens = PAIR_TOKENS[opp.pair];
      if (!tokens) continue;

      const simPassed = await simulateTrade(
        contract, tokens.tokenIn, tokens.tokenOut,
        loanETH.toString(), opp.buyDex, opp.sellDex,
        netProfit, opp.sellPrice, tokens.inSym
      );

      if (simPassed) return { opp, loanETH, netProfit, gasUSD };
    }
  } catch (err) {
    if (!err.message.includes("timeout")) logger.error(`Scan: ${err.message}`);
  }

  return null;
}

function reportStats() {
  const uptime  = ((Date.now() - stats.startTime) / 60000).toFixed(1);
  const winRate = stats.executed + stats.failed > 0
    ? ((stats.executed / (stats.executed + stats.failed)) * 100).toFixed(1) : "0.0";
  logger.info({
    uptime, scans: stats.scans, opps: stats.opps,
    executed: stats.executed, failed: stats.failed,
    missed: stats.missed, winRate: `${winRate}%`,
    netProfitUSD: `$${(stats.totalProfitUSD - stats.totalGasUSD).toFixed(2)}`,
    lastFetchMs: latency.lastFetch, lastExecMs: latency.lastExec,
  });

  if (stats.missed > 5) {
    logger.warn(`⚠️  ${stats.missed} missed — consider upgrading from Railway`);
  }

  syncDashboard();
}

async function loop() {
  while (true) {
    const result = await scan();
    if (result && !isExecuting) {
      isExecuting = true;
      execute(result.opp, result.loanETH, result.netProfit, result.gasUSD)
        .finally(() => { isExecuting = false; });
    }
    await sleep(CONFIG.LOOP_DELAY_MS);
  }
}

async function startWebSocket() {
  const wsUrl = CONFIG.WS_URL;
  const useWS  = wsUrl && (wsUrl.startsWith("wss://") || wsUrl.startsWith("ws://"));
  if (useWS) {
    try {
      const wsProvider = new ethers.WebSocketProvider(wsUrl);
      wsProvider.on("block", (n) => { stats.lastBlock = n; syncDashboard(); });
      wsProvider.on("error", () => setTimeout(startWebSocket, 5000));
      let lastSeen = 0;
      setInterval(() => {
        if (stats.lastBlock === lastSeen && stats.lastBlock > 0) startWebSocket();
        lastSeen = stats.lastBlock;
      }, 60_000);
      logger.info("✅ WebSocket connected");
    } catch { logger.warn("WebSocket failed"); }
  }
}

process.on("uncaughtException", async (err) => {
  logger.error(`Uncaught: ${err.message}`);
  await sendAlert(`⚠️ Bot error: ${err.message.slice(0, 80)}`).catch(() => {});
});

process.on("unhandledRejection", (reason) => {
  logger.error(`Rejection: ${reason}`);
});

async function main() {
  logger.info("FlashArb — Final Build + Dashboard");
  logger.info(`Wallet: ${wallet.address}`);
  try {
    const bal = await withTimeout(httpProvider.getBalance(wallet.address));
    const ethBal = ethers.formatEther(bal);
    logger.info(`ETH: ${ethBal}`);
    if (global.updateStats) global.updateStats({ ethBalance: ethBal });
  } catch {}

  await sendAlert("🚀 FlashArb Final Build started");
  await startWebSocket();
  setInterval(reportStats, 5 * 60 * 1000);
  await loop();
}

initProviders();
main().catch(async (err) => {
  logger.error(`Fatal: ${err.message}`);
  await sleep(5000);
  initProviders();
  main();
});
