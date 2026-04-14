/**
 * alerts.js — Telegram notifications for trades and errors
 * Set up a Telegram bot via @BotFather — free and instant
 */

const https = require("https");

const TELEGRAM_TOKEN  = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

/**
 * Sends a message to your Telegram chat
 */
async function sendAlert(message) {
  if (!TELEGRAM_TOKEN || !TELEGRAM_CHAT_ID) {
    // Silently skip if not configured
    return;
  }

  return new Promise((resolve) => {
    const text = encodeURIComponent(message);
    const url  = `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage?chat_id=${TELEGRAM_CHAT_ID}&text=${text}`;

    https.get(url, (res) => {
      res.on("data", () => {});
      res.on("end", resolve);
    }).on("error", (err) => {
      console.error("Telegram alert failed:", err.message);
      resolve();
    });
  });
}

module.exports = { sendAlert };
