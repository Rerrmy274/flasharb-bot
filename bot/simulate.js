/**
 * simulate.js — Static call simulation before executing
 * Uses correct token decimals for all pairs
 */

const { ethers } = require("ethers");
const logger = require("./logger");

const DEX_ID = { Uniswap: 0, Sushi: 1 };
const TOKEN_DECIMALS = { WETH: 18, USDC: 6, USDT: 6, WBTC: 8, ARB: 18 };

async function simulateTrade(contract, tokenIn, tokenOut, loanAmount, buyDex, sellDex, estimatedProfitUSD, tokenInPrice, tokenInSymbol = "WETH") {
  try {
    const decimals     = TOKEN_DECIMALS[tokenInSymbol] || 18;
    const amountWei    = ethers.parseUnits(loanAmount.toString(), decimals);
    const minProfitTokens = (estimatedProfitUSD * 0.7) / tokenInPrice;
    const minProfitWei = ethers.parseUnits(minProfitTokens.toFixed(decimals > 8 ? 18 : 8), decimals);
    const buyDexId     = DEX_ID[buyDex] ?? 0;
    const sellDexId    = DEX_ID[sellDex] ?? 1;

    await contract.startArb.staticCall(tokenIn, amountWei, buyDexId, sellDexId, tokenOut, minProfitWei);
    logger.info("Simulation passed ✓");
    return true;
  } catch (err) {
    logger.error(`Simulation failed: ${err.message}`);
    return false;
  }
}

module.exports = { simulateTrade, DEX_ID };
