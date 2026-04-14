/**
 * gas.js — Gas Price Monitor & Optimizer
 * Skips trades when gas is too expensive relative to expected profit
 */

const { ethers } = require("ethers");
const logger = require("./logger");

// Max gas price in gwei we're willing to pay on Arbitrum
const MAX_GAS_PRICE_GWEI = 0.5; // Arbitrum is usually 0.1-0.3 gwei
const GAS_UNITS_PER_TRADE = 500_000;

/**
 * Get current gas price in gwei
 */
async function getGasPrice(provider) {
  try {
    const feeData = await provider.getFeeData();
    const gasPriceGwei = parseFloat(ethers.formatUnits(feeData.gasPrice || 0n, "gwei"));
    return gasPriceGwei;
  } catch {
    return 0.3; // default fallback
  }
}

/**
 * Calculate gas cost in USD for a trade
 */
async function calcGasCostUSD(provider, ethPriceUSD) {
  const gasPriceGwei = await getGasPrice(provider);
  const gasETH = (gasPriceGwei * GAS_UNITS_PER_TRADE) / 1e9;
  const gasUSD = gasETH * ethPriceUSD;
  return { gasPriceGwei, gasETH, gasUSD };
}

/**
 * Check if gas price is acceptable for a trade
 * Returns true if we should proceed, false if gas is too expensive
 */
async function isGasAcceptable(provider, netProfitUSD, ethPriceUSD) {
  const { gasPriceGwei, gasUSD } = await calcGasCostUSD(provider, ethPriceUSD);

  if (gasPriceGwei > MAX_GAS_PRICE_GWEI) {
    logger.warn(`⛽ Gas too high: ${gasPriceGwei.toFixed(4)} gwei — skipping trade`);
    return false;
  }

  // Gas cost should not exceed 50% of expected profit
  if (gasUSD > netProfitUSD * 0.5) {
    logger.warn(`⛽ Gas cost ($${gasUSD.toFixed(4)}) too high vs profit ($${netProfitUSD.toFixed(2)}) — skipping`);
    return false;
  }

  logger.info(`⛽ Gas OK: ${gasPriceGwei.toFixed(4)} gwei (~$${gasUSD.toFixed(4)})`);
  return true;
}

module.exports = { getGasPrice, calcGasCostUSD, isGasAcceptable };
