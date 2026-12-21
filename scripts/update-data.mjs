import { mkdir, writeFile } from 'node:fs/promises';

const BAZAAR = 'https://api.hypixel.net/v2/skyblock/bazaar';
const COFL = 'https://sky.coflnet.com/api/bazaar';
const MIN_PRICE = 10000;
const MIN_WEEKLY_COINS = 5e6;
const MAX_ITEMS = 500;
const DELAY = 650;
const DAY = 864e5;

const sleep = ms => new Promise(res => setTimeout(res, ms));
let lastCall = 0;

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    const wait = lastCall + DELAY - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    let status = 0;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'skyblock-bazaar-scanner' } });
      status = res.status;
      if (res.ok) return await res.json();
    } catch (e) {
      if (attempt >= 4) throw e;
    }
    if (attempt >= 4) throw new Error(`HTTP ${status}`);
    await sleep(status === 429 ? 20000 : 5000);
  }
}

function toTime(value) {
  if (typeof value === 'number') return value;
  const s = String(value);
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');
}

const sig = (v, n = 4) => Number(v.toPrecision(n));

function compact(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(p => {
      const buy = Number(p.buy) || 0;
      const sell = Number(p.sell) || 0;
      const hi = Math.max(buy, sell);
      const lo = Math.min(buy, sell) || hi;
      const low = Math.min(...[p.minSell, p.minBuy, lo].map(Number).filter(v => v > 0));
      const volume = (Number(p.buyMovingWeek) || 0) + (Number(p.sellMovingWeek) || 0);
      return [Math.round(toTime(p.timestamp) / 36e5), sig(hi), sig(lo), sig(low), sig(volume || 0, 3)];
    })
    .filter(p => isFinite(p[0]) && p[1] > 0)
    .sort((a, b) => a[0] - b[0]);
}

function pickItems(products) {
  return Object.entries(products)
    .map(([id, p]) => {
      const q = p.quick_status || {};
      const a = p.buy_summary?.[0]?.pricePerUnit || q.buyPrice || 0;
      const b = p.sell_summary?.[0]?.pricePerUnit || q.sellPrice || 0;
      const price = Math.max(a, b);
      const weeklyCoins = Math.min(q.buyMovingWeek || 0, q.sellMovingWeek || 0) * price;
      return { id, price, weeklyCoins };
    })
    .filter(x => x.price >= MIN_PRICE && x.weeklyCoins >= MIN_WEEKLY_COINS)
    .sort((x, y) => y.weeklyCoins - x.weeklyCoins)
    .slice(0, MAX_ITEMS);
}

const bazaar = await getJson(BAZAAR);
const items = pickItems(bazaar.products);
console.log(`${items.length} items ophalen`);

const short = {};
const long = {};
const cutoff60 = Math.round((Date.now() - 60 * DAY) / 36e5);
let done = 0;

for (const [i, { id }] of items.entries()) {
  const tag = encodeURIComponent(id);
  try {
    const week = compact(await getJson(`${COFL}/${tag}/history/week`));
    const end = new Date();
    const start = new Date(end.getTime() - 365 * DAY);
    const year = compact(await getJson(`${COFL}/${tag}/history?start=${start.toISOString()}&end=${end.toISOString()}`));
    short[id] = { w: week, d: year.filter(p => p[0] >= cutoff60) };
    long[id] = year;
    done++;
  } catch (e) {
    console.log(`${id}: ${e.message}`);
  }
  if ((i + 1) % 50 === 0) console.log(`${i + 1}/${items.length}`);
}

if (done < 10) {
  console.error(`Maar ${done} items gelukt, data niet bijgewerkt`);
  process.exit(1);
}

const generated = Date.now();
await mkdir('data', { recursive: true });
await writeFile('data/short.json', JSON.stringify({ generated, items: short }));
await writeFile('data/long.json', JSON.stringify({ generated, items: long }));
console.log(`Klaar: ${done} van ${items.length} items`);
