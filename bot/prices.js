/**
 * prices.js — Multi-DEX, Multi-Pair Price Fetching
 * Mathematically verified UniV3 sqrtPriceX96 formula
 */

const { ethers } = require("ethers");

const TOKENS = {
  WETH: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
  USDC: "0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8",
  USDT: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
  WBTC: "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f",
  ARB:  "0x912CE59144191C1204E64559FE8253a0e49E6548",
};

const DECIMALS = { WETH: 18, USDC: 6, USDT: 6, WBTC: 8, ARB: 18 };

const TOKEN_SYMBOL = Object.fromEntries(
  Object.entries(TOKENS).map(([k, v]) => [v.toLowerCase(), k])
);

const UNI_POOLS = {
  "WETH/USDC": "0xC31E54c7a869B9FcBEcc14363CF510d1c41fa443",
  "WETH/USDT": "0x641C00A822e8b671738d32a431a4Fb6074E5c79d",
  "WBTC/WETH": "0x2f5e87C9312fa29aed5c179E456625D79015299c",
  "ARB/USDC":  "0xb0f6cA40411360c03d41C5fFa09069b523F5C8dD",
};

const SUSHI_PAIRS = {
  "WETH/USDC": "0x905dfCD5649217c42684f23958568e533C711Aa3",
  "WETH/USDT": "0xCB0E5bFa72bBb4d16AB5aA0c60601c438F04b4ad",
  "WBTC/WETH": "0x515e252b2b5c22b4b2b6Df66c2eBeeA871AA4d69",
  "ARB/USDC":  "0xe6A00b565DA3E8E22477E0b64278F905fcC9f769",
};

const CAMELOT_PAIRS = {
  "WETH/USDC": "0x84652bb2539513BAf36e225c930Fdd8eaa63CE27",
  "WETH/USDT": "0xc5eAD8360A9b5B3d08e6cc9EbcC2396f78734d1d",
  "ARB/USDC":  "0xa8328bF6B1b307E3F41c79cD8E4D78D90E08a7e5",
};

const UNI_V3_ABI = [
  "function slot0() external view returns (uint160 sqrtPriceX96, int24, uint16, uint16, uint16, uint8, bool)",
  "function token0() external view returns (address)",
];
const V2_ABI = [
  "function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32)",
  "function token0() external view returns (address)",
];
const CAM_ABI = [
  "function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint16, uint16)",
  "function token0() external view returns (address)",
];

/**
 * UniV3 price formula (mathematically verified):
 *
 * sqrtPriceX96 encodes sqrt(price_t1_raw_per_t0_raw) in Q96 fixed point
 * where raw means in smallest token units (wei).
 *
 * price_t1_raw_per_t0_raw = sqrtPriceX96^2 / 2^192
 *
 * To convert to human-readable price of t1 per t0:
 *   price_t1_per_t0 = (sqrtPriceX96^2 / 2^192) * (10^dec0 / 10^dec1)
 *                   = sqrtPriceX96^2 * 10^(dec0-dec1) / 2^192
 *
 * To get price of BASE in QUOTE where base=t1, quote=t0:
 *   price_base_in_quote = 1 / price_t1_per_t0
 *                       = 2^192 / (sqrtPriceX96^2 * 10^(dec0-dec1))
 *                       = 2^192 * 10^(dec1-dec0) / sqrtPriceX96^2
 *
 * To get price of BASE in QUOTE where base=t0, quote=t1:
 *   price_base_in_quote = price_t1_per_t0
 *                       = sqrtPriceX96^2 * 10^(dec0-dec1) / 2^192
 */
async function getUniV3Price(provider, pair) {
  try {
    const addr = UNI_POOLS[pair];
    if (!addr) return 0;
    const [base, quote] = pair.split("/");
    const c = new ethers.Contract(addr, UNI_V3_ABI, provider);
    const [[sqrtPriceX96], token0addr] = await Promise.all([c.slot0(), c.token0()]);

    const t0sym = TOKEN_SYMBOL[token0addr.toLowerCase()];
    if (!t0sym) return 0;
    const t1sym = t0sym === base ? quote : base;
    const dec0 = DECIMALS[t0sym] || 18;
    const dec1 = DECIMALS[t1sym] || 18;

    const Q192 = BigInt(2) ** BigInt(192);
    const sq   = BigInt(sqrtPriceX96.toString());
    const sq2  = sq * sq;

    let price;
    const baseIsT0 = t0sym === base;

    if (baseIsT0) {
      // price of t0 in t1 = sq2 * 10^(dec0-dec1) / Q192
      if (dec0 >= dec1) {
        const adj = BigInt(10) ** BigInt(dec0 - dec1);
        price = Number(sq2 * adj) / Number(Q192);
      } else {
        const adj = BigInt(10) ** BigInt(dec1 - dec0);
        price = Number(sq2) / Number(Q192 * adj);
      }
    } else {
      // price of t1 in t0 = Q192 * 10^(dec1-dec0) / sq2
      if (dec1 >= dec0) {
        const adj = BigInt(10) ** BigInt(dec1 - dec0);
        price = Number(Q192 * adj) / Number(sq2);
      } else {
        const adj = BigInt(10) ** BigInt(dec0 - dec1);
        price = Number(Q192) / Number(sq2 * adj);
      }
    }

    return (price > 0.000001 && price < 1e12) ? price : 0;
  } catch { return 0; }
}

async function getV2Price(provider, pairMap, abi, pair) {
  try {
    const addr = pairMap[pair];
    if (!addr) return 0;
    const [base, quote] = pair.split("/");
    const c = new ethers.Contract(addr, abi, provider);
    const [reserves, token0addr] = await Promise.all([c.getReserves(), c.token0()]);

    const t0sym = TOKEN_SYMBOL[token0addr.toLowerCase()];
    if (!t0sym) return 0;
    const t1sym = t0sym === base ? quote : base;
    const dec0 = DECIMALS[t0sym] || 18;
    const dec1 = DECIMALS[t1sym] || 18;

    const r0 = Number(ethers.formatUnits(reserves[0], dec0));
    const r1 = Number(ethers.formatUnits(reserves[1], dec1));
    if (!r0 || !r1 || r0 < 0.000001) return 0;

    // price of t1 per t0 (human readable)
    const priceT1perT0 = r1 / r0;
    const baseIsT0 = t0sym === base;
    // price of BASE in QUOTE
    const price = baseIsT0 ? priceT1perT0 : (1 / priceT1perT0);

    return (price > 0.000001 && price < 1e12) ? price : 0;
  } catch { return 0; }
}

async function getAllPrices(provider) {
  const pairs = Object.keys(UNI_POOLS);
  const results = [];

  await Promise.all(pairs.map(async (pair) => {
    const [uniPrice, sushiPrice, camelotPrice] = await Promise.all([
      getUniV3Price(provider, pair),
      getV2Price(provider, SUSHI_PAIRS, V2_ABI, pair),
      getV2Price(provider, CAMELOT_PAIRS, CAM_ABI, pair),
    ]);

    const prices = [
      { dex: "Uniswap", price: uniPrice },
      { dex: "Sushi",   price: sushiPrice },
      { dex: "Camelot", price: camelotPrice },
    ].filter(p => p.price > 0.01 && p.price < 1e9);

    for (let i = 0; i < prices.length; i++) {
      for (let j = i + 1; j < prices.length; j++) {
        const spread    = Math.abs(prices[i].price - prices[j].price);
        const minPrice  = Math.min(prices[i].price, prices[j].price);
        const spreadPct = (spread / minPrice) * 100;

        if (spreadPct > 5) continue; // reject bad data

        results.push({
          pair,
          buyDex:    prices[i].price < prices[j].price ? prices[i].dex : prices[j].dex,
          sellDex:   prices[i].price < prices[j].price ? prices[j].dex : prices[i].dex,
          buyPrice:  Math.min(prices[i].price, prices[j].price),
          sellPrice: Math.max(prices[i].price, prices[j].price),
          spread,
          spreadPct,
        });
      }
    }
  }));

  return results.sort((a, b) => b.spreadPct - a.spreadPct);
}

module.exports = { getAllPrices, TOKENS };
