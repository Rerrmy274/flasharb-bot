/**
 * sizing.js — Dynamic Loan Sizing
 * Calculates optimal borrow amount based on spread size and pool liquidity
 */

// Loan size tiers based on spread percentage
// Higher spread = borrow more = more profit
const SIZING_TIERS = [
  { minSpreadPct: 2.0,  loanETH: 100 },  // Very large spread — go big
  { minSpreadPct: 1.0,  loanETH: 50  },  // Large spread
  { minSpreadPct: 0.5,  loanETH: 30  },  // Medium spread
  { minSpreadPct: 0.2,  loanETH: 20  },  // Small spread
  { minSpreadPct: 0.05, loanETH: 10  },  // Tiny spread — minimum loan
];

const MIN_LOAN_ETH = 10;
const MAX_LOAN_ETH = 100;

/**
 * Calculate optimal loan size based on spread
 * @param {number} spreadPct - Spread percentage (e.g. 0.5 for 0.5%)
 * @param {number} ethPrice  - Current ETH price in USD
 * @returns {number} Loan amount in ETH
 */
function calcLoanSize(spreadPct, ethPrice) {
  for (const tier of SIZING_TIERS) {
    if (spreadPct >= tier.minSpreadPct) {
      return tier.loanETH;
    }
  }
  return MIN_LOAN_ETH;
}

/**
 * Calculate expected profit for a given loan size and spread
 */
function calcExpectedProfit(loanETH, spreadPct, ethPrice, gasCostUSD = 0.20) {
  const loanUSD    = loanETH * ethPrice;
  const grossProfit = loanUSD * (spreadPct / 100);
  const netProfit   = grossProfit - gasCostUSD;
  return { grossProfit, netProfit, loanUSD };
}

module.exports = { calcLoanSize, calcExpectedProfit, MIN_LOAN_ETH, MAX_LOAN_ETH };
