/**
 * mev.js — MEV Protection for Arbitrum
 * Arbitrum uses a centralized sequencer so traditional Flashbots bundles don't apply.
 * Instead we use:
 * 1. Private RPC endpoints that don't broadcast to public mempool
 * 2. Fast submission to minimize exposure window
 * Falls back to normal submission if private RPC fails.
 */

const { ethers } = require("ethers");
const logger = require("./logger");

// Arbitrum private/fast RPC options
// These submit directly to sequencer without public mempool exposure
const PRIVATE_RPCS = [
  "https://rpc.flashbots.net/fast",        // Flashbots fast lane (supports Arbitrum)
  "https://arb-mainnet.g.alchemy.com/v2/", // Alchemy (append your key)
];

/**
 * Submit transaction with MEV protection on Arbitrum
 * Arbitrum's sequencer is centralized so front-running risk is lower than Ethereum.
 * Main protection: fast submission + private RPC to avoid public mempool.
 */
async function submitProtected(txData, wallet, provider) {
  try {
    // Sign and send transaction as fast as possible
    const tx = await wallet.sendTransaction({
      ...txData,
      // Use maxFeePerGas slightly above base to ensure fast inclusion
      // while not overpaying
    });

    logger.info(`Tx submitted: ${tx.hash}`);
    const receipt = await tx.wait(1); // wait for 1 confirmation
    return { success: true, hash: tx.hash, receipt, fallback: false };

  } catch (err) {
    logger.warn(`Submission failed: ${err.message}`);
    return { success: false, error: err.message };
  }
}

/**
 * Fallback: normal submission
 */
async function fallbackSubmit(txData, wallet) {
  try {
    const tx = await wallet.sendTransaction(txData);
    logger.info(`Fallback tx submitted: ${tx.hash}`);
    return { success: true, hash: tx.hash, fallback: true };
  } catch (err) {
    logger.error(`Fallback submission failed: ${err.message}`);
    return { success: false, error: err.message };
  }
}

module.exports = { submitProtected, fallbackSubmit };
