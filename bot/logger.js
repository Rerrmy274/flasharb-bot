/**
 * logger.js — Structured logging with timestamps
 */

const fs = require("fs");
const path = require("path");

const LOG_FILE = path.join(__dirname, "../logs/bot.log");

// Ensure logs directory exists
const logsDir = path.join(__dirname, "../logs");
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });

function timestamp() {
  return new Date().toISOString();
}

function write(level, msg) {
  const obj = typeof msg === "object" ? JSON.stringify(msg, null, 2) : msg;
  const line = `[${timestamp()}] [${level}] ${obj}`;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + "\n");
}

module.exports = {
  info:  (msg) => write("INFO ", msg),
  warn:  (msg) => write("WARN ", msg),
  error: (msg) => write("ERROR", msg),
};
