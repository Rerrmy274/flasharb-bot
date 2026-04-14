/**
 * deploy.js — Deploys FlashArb.sol to Arbitrum One
 * Run: node scripts/deploy.js
 */

require("dotenv").config({ path: "./config/.env" });
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");

async function main() {
  const RPC_URL    = process.env.ARB_RPC_URL;
  const PRIVATE_KEY = process.env.PRIVATE_KEY;

  if (!RPC_URL || !PRIVATE_KEY) {
    throw new Error("Set ARB_RPC_URL and PRIVATE_KEY in config/.env");
  }

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet   = new ethers.Wallet(PRIVATE_KEY, provider);

  console.log("Deploying from:", wallet.address);

  const balance = await provider.getBalance(wallet.address);
  console.log("ETH balance:", ethers.formatEther(balance), "ETH");

  if (balance < ethers.parseEther("0.005")) {
    throw new Error("Need at least 0.005 ETH on Arbitrum for deployment gas");
  }

  // Read compiled contract — you must compile with: npx hardhat compile
  const artifactPath = path.join(__dirname, "../artifacts/contracts/FlashArb.sol/FlashArb.json");
  if (!fs.existsSync(artifactPath)) {
    throw new Error("Compile the contract first: npx hardhat compile");
  }

  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  const factory  = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);

  console.log("Deploying FlashArb...");
  const contract = await factory.deploy({
    gasLimit: 2_000_000,
  });

  await contract.waitForDeployment();
  const address = await contract.getAddress();

  console.log("✅ Deployed at:", address);
  console.log("Arbitrum explorer:", `https://arbiscan.io/address/${address}`);

  // Save address to config
  const envPath = path.join(__dirname, "../config/.env");
  let envContent = fs.readFileSync(envPath, "utf8");

  if (envContent.includes("CONTRACT_ADDRESS=")) {
    envContent = envContent.replace(/CONTRACT_ADDRESS=.*/, `CONTRACT_ADDRESS=${address}`);
  } else {
    envContent += `\nCONTRACT_ADDRESS=${address}`;
  }

  fs.writeFileSync(envPath, envContent);
  console.log("CONTRACT_ADDRESS saved to config/.env");
}

main().catch(err => {
  console.error("Deployment failed:", err.message);
  process.exit(1);
});
