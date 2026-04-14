/**
 * server.js — WebSocket API server for dashboard
 * Runs alongside the bot, feeds live data to dashboard.html
 */

require("dotenv").config({ path: "./config/.env" });
const http = require("http");
const fs   = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;

// Shared stats object — bot writes, server reads
// We import from a shared state file
let state = {
  botRunning:     true,
  wallet:         process.env.WALLET_ADDRESS || "0x5c76249359A7d8b80e9AD3c9559FB5D88c6E4EBd",
  ethBalance:     "0.0000",
  network:        "Arbitrum One",
  contractAddress:process.env.CONTRACT_ADDRESS || "",
  scans:          0,
  opps:           0,
  executed:       0,
  failed:         0,
  missed:         0,
  gasSkipped:     0,
  totalProfitUSD: 0,
  totalGasUSD:    0,
  startTime:      Date.now(),
  lastBlock:      0,
  lastFetchMs:    0,
  lastExecMs:     0,
  prices:         {},
  trades:         [],
};

// Export state so bot can update it
global.dashboardState = state;

// ── HTTP server — serves dashboard.html ──
const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/index.html") {
    const file = path.join(__dirname, "public", "dashboard.html");
    if (fs.existsSync(file)) {
      res.writeHead(200, { "Content-Type": "text/html" });
      fs.createReadStream(file).pipe(res);
    } else {
      res.writeHead(404);
      res.end("Dashboard not found. Place dashboard.html in /public folder.");
    }
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

// ── WebSocket server — pushes live updates to dashboard ──
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  console.log("Dashboard connected");

  // Send full state immediately on connect
  ws.send(JSON.stringify({ type: "state", data: state }));

  // Keep alive ping
  const ping = setInterval(() => {
    if (ws.readyState === ws.OPEN) ws.ping();
  }, 30_000);

  ws.on("close", () => clearInterval(ping));
  ws.on("error", () => clearInterval(ping));
});

// ── Broadcast state to all connected dashboards ──
function broadcast(type, data) {
  const msg = JSON.stringify({ type, data });
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(msg);
  });
}

// Push full state every 3 seconds
setInterval(() => broadcast("state", state), 3000);

// ── API for bot to push updates ──
global.pushTrade = function(trade) {
  state.trades.unshift(trade);
  if (state.trades.length > 100) state.trades.pop();
  broadcast("trade", trade);
};

global.pushPrice = function(prices) {
  state.prices = prices;
};

global.updateStats = function(updates) {
  Object.assign(state, updates);
};

server.listen(PORT, () => {
  console.log(`Dashboard server running on port ${PORT}`);
});

module.exports = { broadcast, state };
