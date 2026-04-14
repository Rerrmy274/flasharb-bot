require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config({ path: "./config/.env" });

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.19",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
    },
  },
  defaultNetwork: "tenderly",
  networks: {
    // Tenderly Virtual Testnet — use this for testing
    tenderly: {
      url: process.env.ARB_RPC_URL || "",
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
      chainId: 42161,
    },
    // Real Arbitrum One — switch to this when going live
    arbitrum: {
      url: "https://arb-mainnet.g.alchemy.com/v2/eKCPNKs5EaJA2WNB6wTY8",
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
      chainId: 42161,
    },
  },
};
