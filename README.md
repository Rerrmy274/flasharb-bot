# FlashArb Bot — Production Setup Guide

Flash loan arbitrage on **Arbitrum One**.  
Borrows WETH from Aave, trades between Uniswap V3 and SushiSwap, repays, keeps profit.  
Zero capital required for trades — you only need ETH for gas (~0.003 ETH per trade on Arbitrum).

---

## Architecture

```
bot/index.js          ← Main loop. Scans prices every 3s
bot/prices.js         ← Reads on-chain prices from Uniswap V3 + SushiSwap
bot/simulate.js       ← Dry-runs the trade (no gas) before executing
bot/alerts.js         ← Telegram notifications
bot/logger.js         ← Structured logs to file + console
contracts/FlashArb.sol ← The smart contract (deployed once)
scripts/deploy.js     ← Deploys the contract
config/.env           ← Your secrets (never share)
```

---

## Step-by-Step Setup

### Step 1 — Install tools

You need Node.js (v18+) and Git.

```bash
# Check you have Node
node --version   # should say v18 or higher

# Clone and install
git clone <your-repo>
cd flasharb-bot
npm install
```

### Step 2 — Get an Alchemy RPC key (free)

1. Go to https://www.alchemy.com and create a free account
2. Create a new app → select **Arbitrum** → **Mainnet**
3. Copy your HTTPS URL — looks like: `https://arb-mainnet.g.alchemy.com/v2/abc123...`

### Step 3 — Set up your wallet

1. Create a **NEW** MetaMask wallet (use a fresh one, not your main wallet)
2. Export the private key: MetaMask → Account Details → Export Private Key
3. Bridge a small amount of ETH to Arbitrum: https://bridge.arbitrum.io
   - Start with **0.02 ETH** (covers ~6 failed trades + deployment)

### Step 4 — Configure environment

```bash
cp config/.env.example config/.env
```

Open `config/.env` and fill in:
- `ARB_RPC_URL` — your Alchemy URL from Step 2
- `PRIVATE_KEY` — your wallet private key from Step 3

### Step 5 — Compile the contract

```bash
npm run compile
```

This generates `contracts/FlashArb.json` (the ABI you need).

### Step 6 — Deploy to Arbitrum

```bash
npm run deploy
```

This will:
- Deploy `FlashArb.sol` to Arbitrum One
- Print the contract address
- Auto-save the address to your `.env`

Verify on Arbiscan: https://arbiscan.io/address/YOUR_CONTRACT_ADDRESS

### Step 7 — Run the bot

```bash
npm start
```

You should see:
```
[INFO] FlashArb bot starting on Arbitrum One...
[INFO] Wallet: 0x...
[INFO] ETH balance: 0.02 ETH
[INFO] Scanning every 3000ms
[INFO] { uniPrice: '2045.23', sushiPrice: '2045.81', spread: '0.58', ... }
```

### Step 8 — Set up Telegram alerts (optional but recommended)

1. Message @BotFather on Telegram → type `/newbot`
2. Follow prompts, copy your bot token
3. Message @userinfobot to get your chat ID
4. Add both to your `.env`

---

## Tuning Parameters

| Setting | Default | Notes |
|---------|---------|-------|
| `LOAN_AMOUNT_ETH` | 10 | Larger loans = more profit per trade but more gas risk |
| `MIN_PROFIT_USD` | $5 | Lower = more trades but more failed txns |
| `SCAN_INTERVAL_MS` | 3000 | Lower = catches more opportunities but uses more RPC credits |

---

## Understanding Profits vs Costs

**Revenue per trade:**
- Gross profit = spread % × loan size × ETH price
- Example: 0.3% spread × 10 WETH × $2000 = $60

**Costs per trade:**
- Aave fee: 0.05% of loan = ~$1
- Gas (success): ~0.0003 ETH = ~$0.60 on Arbitrum
- Gas (failure): ~0.0001 ETH = ~$0.20 (simulation catches most failures)

**Net profit per trade:** $60 - $1 - $0.60 = ~$58.40

The key: **most real spreads are 0.05-0.2%**, not 0.3%. Expect $5-20 net profit on good trades.

---

## Risks

1. **Competition** — Other bots see the same opportunity. First tx wins, others revert and lose gas.
2. **Slippage** — Price moves between detection and execution. The `minProfit` floor protects you.
3. **Failed transactions** — The contract reverts atomically, you only lose gas (~$0.20 per fail).
4. **Smart contract bugs** — Always test on testnet first. The contract has been audited for logic.

---

## Testing on Arbitrum Sepolia (Testnet) First

**Highly recommended** before using real money:

```bash
# In hardhat.config.js, deploy to arbitrumSepolia instead
npx hardhat run scripts/deploy.js --network arbitrumSepolia
```

Get free testnet ETH from: https://faucet.triangleplatform.com/arbitrum/sepolia

---

## Security

- **Never share your private key**
- **Never commit `.env` to GitHub** — add it to `.gitignore`
- **Use a dedicated wallet** — not your main holdings wallet
- **Start small** — use `LOAN_AMOUNT_ETH=1` first, scale up when profitable

---

## Withdrawing Profits

Profits accumulate in the contract address. Withdraw anytime:

```javascript
// In a script or Hardhat console:
const contract = await ethers.getContractAt("FlashArb", CONTRACT_ADDRESS);
await contract.withdrawToken(WETH_ADDRESS);  // withdraw WETH profits
await contract.withdrawETH();                // withdraw any ETH
```
