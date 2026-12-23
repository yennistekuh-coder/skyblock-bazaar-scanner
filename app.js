'use strict';

const API = {
  bazaar: 'https://api.hypixel.net/v2/skyblock/bazaar',
  items: 'https://api.hypixel.net/v2/resources/skyblock/items',
  election: 'https://api.hypixel.net/v2/resources/skyblock/election',
  cofl: 'https://sky.coflnet.com/api/bazaar',
  wiki: 'https://hypixelskyblock.minecraft.wiki/api.php',
};

const TAX = 0.0125;
const HISTORY_TTL = 3 * 3600 * 1000;
const FALLBACK_ITEMS = 150;
const DATA = { short: 'data/short.json', long: 'data/long.json' };
const COFL_DELAY = 700;
const NEWS_DAYS = 45;
const MAX_ROWS = 250;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PERIODS = { '7': '1 week', '30': '1 maand', '60': '2 maanden', '180': '6 maanden', '365': '1 jaar' };
const DEFAULTS = { period: 60, discount: 30, minPrice: 10000, minVolume: 10e6, minProfit: 0, maxPrice: 0, search: '', chip: 'kansen', sort: 'advies', lines: { buy: true, sell: true } };

const GROUPS = {
  mining: /MITHRIL|TITANIUM|GEMSTONE|_GEM$|GLACITE|UMBER|TUNGSTEN|COAL|IRON|GOLD|DIAMOND|LAPIS|REDSTONE|EMERALD|QUARTZ|OBSIDIAN|COBBLESTONE|HARD_STONE|SLUDGE|TREASURITE|STARFALL|SORROW|PLASMA|VOLTA|REFINED_|DRILL|COPPER|MINERAL|BIOFUEL|GOBLIN_EGG/,
  farming: /WHEAT|CARROT|POTATO(?!_BOOK)|PUMPKIN|MELON|SUGAR_CANE|COCOA|INK_SACK:3|CACTUS|MUSHROOM|NETHER_STALK|SEEDS|HAY_BLOCK|COMPOST|CROPIE|SQUASH|FERMENTO|SUNFLOWER|MOONFLOWER|WILD_ROSE|JACOBS/,
  fishing: /FISH|SALMON|SHARK|PRISMARINE|SPONGE|LILY_PAD|WORM_MEMBRANE|LAVA_SHELL|BAIT|CHUM|GLISTENING_SCALE|SQUID/,
  slayer: /REVENANT|ROTTEN_FLESH|TARANTULA|SPIDER_EYE|WOLF_TOOTH|GOLDEN_TOOTH|NULL_|BLAZE|DERELICT|MOLTEN_POWDER|COVENANT|ENDER_PEARL|VAMPIRE|SILK|WEB|SINGED_POWDER|SOULFLOW/,
  dungeons: /ESSENCE_|RECOMBOBULATOR|POTATO_BOOK|KISMET|MASTER_STAR|GIANT_FRAGMENT|WITHER_|_SCROLL$|SKELETON_KEY|SPIRIT_|BONZO|LIVID|NECRON|SCARF|THORN/,
  pets: /GRIFFIN|DAEDALUS|ANCIENT_CLAW|PET_ITEM|KAT_FLOWER|KAT_BOUQUET|PET_CAKE/,
  events: /SPOOKY|CANDY|_GIFT|CHOCOLATE|HOPPITY/,
};

const VERDICTS = {
  koop: { text: 'Koop nu', rank: 0 },
  bijna: { text: 'Bijna goedkoop', rank: 1 },
  risico: { text: 'Goedkoop, maar pas op', rank: 2 },
  normaal: { text: 'Normaal', rank: 3 },
  duur: { text: 'Duur nu', rank: 4 },
  leeg: { text: 'Nog niet gescand', rank: 5 },
};

const CHIPS = [
  ['kansen', 'Koopkansen', r => r.verdict === 'koop' || r.verdict === 'bijna'],
  ['duur', 'Duur nu (verkopen)', r => r.verdict === 'duur'],
  ['pasop', 'Pas op', r => r.verdict === 'risico' || (r.hist && r.hist.warnings.length > 0)],
  ['nieuws', 'In patch notes', r => r.tags.some(t => ['nieuws', 'slecht', 'goed'].includes(t.key))],
  ['mayor', 'Mayor', r => r.tags.some(t => t.key === 'mayor')],
  ['alle', 'Alles', () => true],
];

const by = (get, dir) => (a, b) => {
  const x = get(a);
  const y = get(b);
  if (x == null && y == null) return 0;
  if (x == null) return 1;
  if (y == null) return -1;
  return (x - y) * dir;
};

const SORTS = {
  winst: by(r => r.hist?.profit, -1),
  'winst-laag': by(r => r.hist?.profit, 1),
  procent: by(r => r.hist?.diff, 1),
  volume: by(r => r.weeklyCoins, -1),
};

const $ = sel => document.querySelector(sel);
const sleep = ms => new Promise(res => setTimeout(res, ms));

function load(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

const state = {
  settings: { ...DEFAULTS, ...load('bzs-settings', {}) },
  products: null,
  bazaarTime: 0,
  error: null,
  names: {},
  npc: {},
  history: load('bzs-history2', {}),
  pre: { short: null, long: null, generated: 0, longLoading: false, failed: false },
  candidates: [],
  queue: [],
  queued: new Set(),
  election: null,
  news: [],
  newsIndex: {},
  newsStatus: 'laden',
  rows: [],
  byId: {},
  selected: null,
  buyForm: false,
  flips: load('bzs-flips', []),
  tab: 'kansen',
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function coins(n) {
  if (n == null || !isFinite(n)) return '–';
  const a = Math.abs(n);
  if (a >= 999.5e6) return (n / 1e9).toFixed(2) + 'B';
  if (a >= 999.5e3) return (n / 1e6).toFixed(a >= 99.95e6 ? 0 : a >= 9.995e6 ? 1 : 2) + 'M';
  if (a >= 999.5) return (n / 1e3).toFixed(a >= 99.95e3 ? 0 : 1) + 'k';
  return n.toFixed(a >= 99.95 ? 0 : 1);
}

const plus = n => (n > 0 ? '+' : '') + coins(n);
const percent = x => (x == null || !isFinite(x) ? '–' : Math.round(Math.abs(x) * 100) + '%');

function parseCoins(value) {
  const m = String(value).trim().toLowerCase().replace(/,/g, '.').match(/^([\d.]+)\s*([kmb])?$/);
  if (!m) return null;
  return parseFloat(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1);
}

const titleCase = s => s.toLowerCase().split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

function prettyName(id) {
  let m = id.match(/^ENCHANTMENT_(?:ULTIMATE_)?(.+)_(\d+)$/);
  if (m) return `${titleCase(m[1])} ${ROMAN[+m[2]] || m[2]}`;
  m = id.match(/^ESSENCE_(.+)$/);
  if (m) return `${titleCase(m[1])} Essence`;
  m = id.match(/^SHARD_(.+)$/);
  if (m) return `${titleCase(m[1])} Shard`;
  return titleCase(id.replace(/:\d+$/, ''));
}

const nameOf = id => state.names[id] || prettyName(id);
const groupsOf = id => Object.keys(GROUPS).filter(g => GROUPS[g].test(id));
const dateNl = t => new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });

function median(values) {
  const s = values.filter(v => v > 0 && isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function rollingMedian(values, half) {
  return values.map((_, i) => median(values.slice(Math.max(0, i - half), i + half + 1)));
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    err.retry = Number(res.headers.get('retry-after')) || 0;
    throw err;
  }
  return res.json();
}

async function loadItems() {
  const cached = load('bzs-items', null);
  if (cached && Date.now() - cached.t < 24 * 3600e3) {
    state.names = cached.names;
    state.npc = cached.npc;
    return;
  }
  try {
    const data = await getJson(API.items);
    const names = {};
    const npc = {};
    for (const item of data.items) {
      names[item.id] = item.name.replace(/§./g, '');
      if (item.npc_sell_price) npc[item.id] = item.npc_sell_price;
    }
    state.names = names;
    state.npc = npc;
    save('bzs-items', { t: Date.now(), names, npc });
  } catch {
    state.names = cached?.names || {};
    state.npc = cached?.npc || {};
  }
}

async function loadBazaar() {
  try {
    const data = await getJson(API.bazaar);
    state.products = data.products;
    state.bazaarTime = data.lastUpdated || Date.now();
    state.error = null;
  } catch (e) {
    state.error = `Bazaar niet bereikbaar (${e.message})`;
  }
  matchNews();
  recompute();
  scheduleHistory();
  checkFlips();
}

async function loadElection() {
  try {
    state.election = await getJson(API.election);
  } catch {
    state.election = null;
  }
  recompute();
}

function plainWiki(text) {
  return text
    .replace(/\[\[(?:File|Image|Category):[^\]]*\]\]/gi, '')
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, ' ');
}

function parseChangelog(page, wikitext) {
  const linked = plainWiki(wikitext);
  const tpl = linked.match(/\{\{Update Link\|([^}]*)\}\}/);
  const field = key => {
    const m = tpl && tpl[1].match(new RegExp(`(?:^|\\|)\\s*${key}\\s*=([^|]*)`));
    return m ? m[1].trim() : '';
  };
  const post = field('post');
  return {
    date: page.date.getTime(),
    title: field('title') || page.title.replace('Changelog/', 'Patch notes '),
    description: field('description'),
    wiki: `https://hypixelskyblock.minecraft.wiki/w/${encodeURI(page.title.replace(/ /g, '_'))}`,
    forum: /^\d+$/.test(post) ? `https://hypixel.net/threads/${post}/` : null,
    plain: linked.replace(/\{\{|\}\}|\||[=*#]/g, ' ').replace(/\s+/g, ' '),
    items: [],
  };
}

async function loadNews() {
  try {
    const year = new Date().getFullYear();
    const lists = await Promise.all([year, year - 1].map(y =>
      getJson(`${API.wiki}?action=query&list=allpages&apprefix=${encodeURIComponent(`Changelog/${y}/`)}&aplimit=max&format=json&origin=*`)
    ));
    const cutoff = Date.now() - NEWS_DAYS * 864e5;
    const pages = lists
      .flatMap(list => list.query?.allpages || [])
      .map(p => {
        const m = p.title.match(/^Changelog\/(\d{4})\/([A-Za-z]+)[ _](\d{1,2})$/);
        const month = m ? MONTHS.indexOf(m[2]) : -1;
        return month < 0 ? null : { title: p.title, date: new Date(+m[1], month, +m[3]) };
      })
      .filter(p => p && p.date.getTime() >= cutoff)
      .sort((a, b) => b.date - a.date)
      .slice(0, 12);
    const news = [];
    for (const page of pages) {
      const data = await getJson(`${API.wiki}?action=parse&page=${encodeURIComponent(page.title)}&prop=wikitext&format=json&origin=*`);
      news.push(parseChangelog(page, data.parse?.wikitext?.['*'] || ''));
    }
    state.news = news;
    state.newsStatus = 'ok';
  } catch {
    state.newsStatus = 'fout';
  }
  matchNews();
  recompute();
}

function wordIndex(text, word) {
  let i = text.indexOf(word);
  while (i !== -1) {
    const before = text[i - 1] || ' ';
    const after = text[i + word.length] || ' ';
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return i;
    i = text.indexOf(word, i + 1);
  }
  return -1;
}

function snippet(text, i, length) {
  const dot = text.lastIndexOf('. ', i);
  const start = Math.max(dot < 0 ? 0 : dot + 2, i - 140);
  const next = text.indexOf('. ', i + length);
  const end = Math.min(next < 0 ? text.length : next + 1, i + length + 200);
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}

function matchNews() {
  state.newsIndex = {};
  if (!state.products || !state.news.length) return;
  const names = Object.keys(state.products)
    .map(id => [id, nameOf(id).toLowerCase()])
    .filter(([, name]) => name.length >= 5);
  for (const item of state.news) {
    const lower = item.plain.toLowerCase();
    item.snips = {};
    item.items = [];
    for (const [id, name] of names) {
      const i = wordIndex(lower, name);
      if (i < 0) continue;
      item.items.push(id);
      item.snips[id] = snippet(item.plain, i, name.length);
    }
    for (const id of item.items) (state.newsIndex[id] ||= []).push(item);
  }
}

const histKey = id => `${id}|${state.settings.period}`;
const sliceDays = (points, days) => {
  const from = Date.now() - days * 864e5;
  return points.filter(p => p[0] >= from);
};

function prePoints(id, period = state.settings.period) {
  if (period <= 7) return state.pre.short?.[id]?.w || null;
  if (period <= 60) {
    const d = state.pre.short?.[id]?.d;
    return d ? sliceDays(d, period) : null;
  }
  const y = state.pre.long?.[id];
  return y ? sliceDays(y, period) : null;
}

const fresh = id => {
  if (prePoints(id)?.length >= 6) return true;
  const h = state.history[histKey(id)];
  return h && Date.now() - h.t < HISTORY_TTL;
};

async function loadPre(kind) {
  if (kind === 'long') state.pre.longLoading = true;
  try {
    const data = await getJson(`${DATA[kind]}?v=${Math.floor(Date.now() / 6e5)}`);
    const toMs = list => list.map(p => [p[0] * 36e5, p[1], p[2], p[3], p[4]]);
    const items = {};
    for (const [id, v] of Object.entries(data.items)) {
      items[id] = kind === 'short' ? { w: toMs(v.w), d: toMs(v.d) } : toMs(v);
    }
    state.pre[kind] = items;
    state.pre.generated = data.generated;
  } catch {
    if (kind === 'short') state.pre.failed = true;
  }
  if (kind === 'long') state.pre.longLoading = false;
}

function scheduleHistory() {
  if (!state.rows.length) return;
  const s = state.settings;
  if (s.period > 60 && state.pre.short && !state.pre.long && !state.pre.longLoading) {
    loadPre('long').then(() => { recompute(); scheduleHistory(); });
  }
  const usePre = state.pre.short && (s.period <= 60 || state.pre.long);
  state.candidates = usePre
    ? []
    : state.rows
      .filter(r => r.instabuy >= s.minPrice && r.weeklyCoins >= s.minVolume)
      .sort((a, b) => b.weeklyCoins - a.weeklyCoins)
      .slice(0, state.pre.short ? 0 : FALLBACK_ITEMS)
      .map(r => r.id);
  for (const f of state.flips) if (!state.candidates.includes(f.id)) state.candidates.push(f.id);
  state.queue = state.queue.filter(key => state.candidates.includes(key.split('|')[0]) || key.split('|')[0] === state.selected);
  state.queued = new Set(state.queue);
  for (const id of state.candidates) if (!fresh(id)) enqueue(id);
  pump();
}

function enqueue(id, priority = false) {
  const key = histKey(id);
  if (state.queued.has(key)) {
    if (priority) state.queue = [key, ...state.queue.filter(x => x !== key)];
    return;
  }
  state.queued.add(key);
  if (priority) state.queue.unshift(key);
  else state.queue.push(key);
}

let pumping = false;
let lastCall = 0;

async function cofl(path) {
  for (let attempt = 0; ; attempt++) {
    const wait = lastCall + COFL_DELAY - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    try {
      return await getJson(`${API.cofl}/${path}`);
    } catch (e) {
      if (e.status === 429 && attempt < 3) {
        await sleep((e.retry || 10) * 1000);
        continue;
      }
      throw e;
    }
  }
}

function toTime(value) {
  if (typeof value === 'number') return value;
  const s = String(value);
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');
}

function compact(raw) {
  if (!Array.isArray(raw)) return [];
  const r1 = v => Math.round(v * 10) / 10;
  return raw
    .map(p => {
      const buy = Number(p.buy) || 0;
      const sell = Number(p.sell) || 0;
      const hi = Math.max(buy, sell);
      const lo = Math.min(buy, sell) || hi;
      const low = Math.min(...[p.minSell, p.minBuy, lo].map(Number).filter(v => v > 0));
      return [toTime(p.timestamp), r1(hi), r1(lo), r1(low), (Number(p.buyMovingWeek) || 0) + (Number(p.sellMovingWeek) || 0)];
    })
    .filter(p => isFinite(p[0]) && p[1] > 0)
    .sort((a, b) => a[0] - b[0]);
}

async function fetchHistory(key) {
  const [id, period] = key.split('|');
  const tag = encodeURIComponent(id);
  let raw;
  if (Number(period) <= 7) {
    raw = await cofl(`${tag}/history/week`);
  } else {
    const end = new Date();
    const start = new Date(end.getTime() - Number(period) * 864e5);
    raw = await cofl(`${tag}/history?start=${start.toISOString()}&end=${end.toISOString()}`);
  }
  state.history[key] = { t: Date.now(), points: compact(raw) };
}

function saveHistory() {
  const now = Date.now();
  const entries = Object.entries(state.history).filter(([, h]) => now - h.t < 6 * 3600e3).sort((a, b) => b[1].t - a[1].t);
  state.history = Object.fromEntries(entries);
  for (let n = entries.length; n > 0; n = Math.floor(n * 0.7)) {
    if (save('bzs-history2', Object.fromEntries(entries.slice(0, n)))) return;
  }
}

async function pump() {
  if (pumping) return;
  pumping = true;
  let count = 0;
  while (state.queue.length) {
    const key = state.queue.shift();
    try {
      await fetchHistory(key);
    } catch (e) {
      state.history[key] = { t: Date.now(), points: [], error: e.message };
    }
    state.queued.delete(key);
    recompute();
    if (++count % 15 === 0) saveHistory();
  }
  saveHistory();
  pumping = false;
  checkFlips();
  render();
}

function trendPerMonth(points) {
  const span = (points[points.length - 1][0] - points[0][0]) / 864e5;
  if (points.length < 10 || span < 20) return null;
  const xy = points.map(p => [p[0] / 864e5, Math.log((p[1] + p[2]) / 2)]);
  const n = xy.length;
  const mx = xy.reduce((s, p) => s + p[0], 0) / n;
  const my = xy.reduce((s, p) => s + p[1], 0) / n;
  let num = 0;
  let den = 0;
  for (const [x, y] of xy) {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  }
  return den ? Math.exp((num / den) * 30) - 1 : null;
}

function volumeChange(points) {
  if (points.length < 20) return null;
  const k = Math.max(3, Math.round(points.length / 8));
  const first = points.slice(0, k).reduce((s, p) => s + p[4], 0) / k;
  const last = points.slice(-k).reduce((s, p) => s + p[4], 0) / k;
  return first ? last / first - 1 : null;
}

function earlierDips(points, discount) {
  const base = rollingMedian(points.map(p => p[1]), Math.max(3, Math.round(points.length / 20)));
  const events = [];
  let cur = null;
  points.forEach((p, i) => {
    const hit = base[i] && p[1] <= base[i] * (1 - discount);
    if (hit && !cur) cur = { start: i, end: i, t: p[0], value: p[1] };
    else if (hit) {
      cur.end = i;
      if (p[1] < cur.value) Object.assign(cur, { t: p[0], value: p[1] });
    } else if (cur) {
      events.push(cur);
      cur = null;
    }
  });
  if (cur) events.push(cur);
  const last = points.length - 1;
  const closed = events.filter(e => e.end < last - 1);
  const recovered = closed.filter(e => points.slice(e.end + 1).some((p, k) => p[1] >= base[e.end + 1 + k] * 0.93));
  return { events: closed, recovered: recovered.length };
}

function historyMetrics(points, row, discount) {
  const buys = points.map(p => p[1]);
  const normal = median(buys);
  const now = row.instabuy;
  const low = Math.min(...buys, now || Infinity);
  const high = Math.max(...buys, now || 0);
  const diff = now && normal ? now / normal - 1 : null;
  const dips = earlierDips(points, discount);
  const trend = trendPerMonth(points);
  const volume = volumeChange(points);
  const profit = now && normal ? normal * (1 - TAX) - now : null;
  const spanDays = (points[points.length - 1][0] - points[0][0]) / 864e5;
  const recent = spanDays >= 28 ? median(points.filter(p => p[0] >= Date.now() - 14 * 864e5).map(p => p[1])) : null;
  const warnings = [];
  let risky = false;
  if (recent && normal && recent <= normal * (1 - discount / 2)) {
    warnings.push(`Staat al minstens 2 weken ver onder normaal (gemiddeld ${coins(recent)} in de laatste 2 weken). Dit lijkt geen dip maar een nieuwe, lagere prijs, bijvoorbeeld door een update.`);
    risky = true;
  }
  if (trend != null && trend <= -0.15 && volume != null && volume <= -0.3) {
    warnings.push(`De prijs zakt al weken (ongeveer ${percent(trend)} per maand) en er wordt ${percent(volume)} minder gehandeld. Misschien niet meer meta: dan komt de prijs niet terug.`);
    risky = true;
  } else if (trend != null && trend <= -0.25) {
    warnings.push(`De prijs zakt hard (ongeveer ${percent(trend)} per maand). Wacht liever tot hij stopt met zakken.`);
    risky = true;
  } else if (trend != null && trend <= -0.15) {
    warnings.push(`De prijs zakt al een tijdje (ongeveer ${percent(trend)} per maand).`);
  }
  if (diff != null && diff <= -discount / 2 && dips.events.length === 0) {
    warnings.push('Is in deze periode niet eerder zo laag geweest. Kan een dip zijn, maar ook een nieuwe, lagere prijs.');
  }
  return { points, normal, low, high, now, diff, dips, trend, volume, profit, warnings, risky, spanDays };
}

function context() {
  const e = state.election;
  const mayor = e?.mayor ? { key: e.mayor.key, name: e.mayor.name } : null;
  const minister = e?.mayor?.minister ? { key: e.mayor.minister.key, name: e.mayor.minister.name } : null;
  const cands = e?.current?.candidates || [];
  const lead = cands.length ? cands.reduce((a, b) => ((b.votes || 0) > (a.votes || 0) ? b : a)) : null;
  return { discount: state.settings.discount / 100, mayor, minister, next: lead ? { key: lead.key, name: lead.name } : null };
}

function analyse(id, p, ctx) {
  const q = p.quick_status || {};
  const a = p.buy_summary?.[0]?.pricePerUnit || q.buyPrice || 0;
  const b = p.sell_summary?.[0]?.pricePerUnit || q.sellPrice || 0;
  const instabuy = a && b ? Math.max(a, b) : a || null;
  const instasell = a && b ? Math.min(a, b) : b || null;
  const weeklyUnits = Math.min(q.buyMovingWeek || 0, q.sellMovingWeek || 0);
  const margin = instabuy && instasell ? instabuy * (1 - TAX) - instasell : null;
  const row = {
    id,
    name: nameOf(id),
    instabuy,
    instasell,
    margin,
    marginPct: margin != null ? margin / instasell : null,
    spread: instabuy && instasell ? 1 - instasell / instabuy : null,
    profitHour: margin > 0 ? (margin * weeklyUnits) / 168 : 0,
    weeklyUnits,
    weeklyCoins: weeklyUnits * (instabuy || instasell || 0),
    supply: q.buyVolume || 0,
    demand: q.sellVolume || 0,
    instaBuys: q.buyMovingWeek || 0,
    instaSells: q.sellMovingWeek || 0,
    npc: state.npc[id] || null,
    groups: groupsOf(id),
    hist: null,
    tags: [],
    verdict: 'leeg',
  };
  const points = prePoints(id) || state.history[histKey(id)]?.points;
  if (points && points.length >= 6) row.hist = historyMetrics(points, row, ctx.discount);
  judge(row, ctx);
  return row;
}

function dailyPoints(id) {
  return state.pre.short?.[id]?.d || state.pre.long?.[id] || state.history[histKey(id)]?.points || null;
}

function patchTag(r, h) {
  const news = state.newsIndex[r.id];
  if (!news?.length) return;
  const latest = news.reduce((a, b) => (b.date > a.date ? b : a));
  const pts = dailyPoints(r.id);
  const before = pts ? median(pts.filter(p => p[0] < latest.date && p[0] >= latest.date - 7 * 864e5).map(p => p[1])) : null;
  const change = before && r.instabuy ? r.instabuy / before - 1 : null;
  const when = dateNl(latest.date);
  const why = `Genoemd in: ${news.map(n => n.title).join(', ')}.`;
  if (change != null && change <= -0.15) {
    r.tags.push({ key: 'slecht', text: `Na patch ${percent(change)} gezakt`, why: `${why} Sinds ${when} is de prijs ${percent(change)} gezakt.` });
    if (h) {
      h.warnings.unshift(`Sinds de patch notes van ${when} is de prijs ${percent(change)} gezakt. Waarschijnlijk is het item door de update minder waard geworden en kan hij verder zakken. Lees eerst wat er veranderd is.`);
      h.risky = true;
    }
  } else if (change != null && change >= 0.15) {
    r.tags.push({ key: 'goed', text: `Na patch ${percent(change)} gestegen`, why: `${why} Sinds ${when} is de prijs ${percent(change)} gestegen.` });
  } else {
    r.tags.push({ key: 'nieuws', text: 'In patch notes', why: change != null ? `${why} Sinds ${when} is de prijs ongeveer gelijk gebleven.` : why });
  }
}

function judge(r, ctx) {
  const h = r.hist;
  const d = ctx.discount;
  patchTag(r, h);
  if (h) {
    if (r.instaSells > r.instaBuys * 1.7 && r.supply > r.demand * 2) {
      h.warnings.push('Er wordt nu veel meer verkocht dan gekocht en er ligt veel aanbod. De prijs kan nog verder zakken.');
    }
    if (r.weeklyCoins < 5e6) {
      h.warnings.push('Er wordt weinig gehandeld: je raakt hem misschien niet snel kwijt.');
      h.risky = true;
    }
    if (r.spread != null && r.spread > 0.1) {
      h.warnings.push(`Groot verschil tussen direct kopen (${coins(r.instabuy)}) en de hoogste buy order (${coins(r.instasell)}): ${percent(r.spread)}. Een buy order wordt hier bijna nooit gevuld, en direct verkopen levert maar ${coins(r.instasell)} op.`);
      if (r.spread > 0.2) h.risky = true;
    }
    if (h.diff == null) r.verdict = 'normaal';
    else if (h.diff <= -d) r.verdict = h.risky ? 'risico' : 'koop';
    else if (h.diff <= -d / 2) r.verdict = h.risky ? 'risico' : 'bijna';
    else if (h.diff >= 0.15) r.verdict = 'duur';
    else r.verdict = 'normaal';
    if (h.diff != null && h.diff >= d) {
      h.warnings.push('Staat nu ver boven normaal. Vaak opgekocht om de prijs op te drijven, of door een update. Niet kopen.');
    }
  }
  if (ctx.mayor && r.groups.includes(ctx.mayor.key)) r.tags.push({ key: 'mayor', text: `Mayor ${ctx.mayor.name}`, why: `${ctx.mayor.name} is nu mayor en beïnvloedt dit gebied.` });
  else if (ctx.minister && r.groups.includes(ctx.minister.key)) r.tags.push({ key: 'mayor', text: `Minister ${ctx.minister.name}`, why: `${ctx.minister.name} is nu minister en beïnvloedt dit gebied.` });
  if (ctx.next && ctx.next.key !== ctx.mayor?.key && r.groups.includes(ctx.next.key)) {
    r.tags.push({ key: 'mayor', text: `Straks ${ctx.next.name}`, why: `${ctx.next.name} wint nu de verkiezing. Wordt die mayor, dan verandert de vraag in dit gebied.` });
  }
}

function sentence(r) {
  const h = r.hist;
  if (!h) return 'Nog niet gescand. Klik om de prijshistorie te laden.';
  const p = h.spanDays < state.settings.period * 0.8 ? `${Math.max(1, Math.round(h.spanDays))} dagen` : PERIODS[state.settings.period];
  const dips = h.dips.events.length;
  const back = dips ? ` Kwam ${dips}× eerder zo laag en ${h.dips.recovered === dips ? 'ging daarna steeds weer omhoog' : `ging daarna ${h.dips.recovered} van de ${dips} keer weer omhoog`}.` : '';
  switch (r.verdict) {
    case 'koop': return `Nu ${percent(h.diff)} goedkoper dan normaal (${p}).${back}`;
    case 'bijna': return `Nu ${percent(h.diff)} goedkoper dan normaal (${p}).${back}`;
    case 'risico': return `Nu ${percent(h.diff)} goedkoper dan normaal, maar pas op: ${h.warnings[0] ? h.warnings[0].charAt(0).toLowerCase() + h.warnings[0].slice(1) : ''}`;
    case 'duur': return `Nu ${percent(h.diff)} duurder dan normaal (${p}). Heb je hem? Goed moment om te verkopen.`;
    default: return `Staat rond de normale prijs (${p}).`;
  }
}

function rangeBar(r, big = false) {
  const h = r.hist;
  if (!h) return '<div class="range empty"><span class="dim">Nog geen historie</span></div>';
  const span = h.high - h.low || 1;
  const pos = v => Math.max(0, Math.min(100, ((v - h.low) / span) * 100));
  return `<div class="range ${big ? 'big' : ''}">
    <div class="track"><i class="norm" style="left:${pos(h.normal)}%"></i><i class="dot v-${r.verdict}" style="left:${pos(h.now ?? h.normal)}%"></i></div>
    <div class="ends"><span>laagst <b>${coins(h.low)}</b></span><span>normaal <b>${coins(h.normal)}</b></span><span>hoogst <b>${coins(h.high)}</b></span></div>
  </div>`;
}

const verdictBadge = r => `<span class="verdict v-${r.verdict}">${VERDICTS[r.verdict].text}</span>`;
const tagsHtml = r => r.tags.map(t => `<span class="tag tag-${t.key}" title="${esc(t.why)}">${esc(t.text)}</span>`).join('');

function recompute() {
  if (state.products) {
    const ctx = context();
    state.rows = Object.entries(state.products).map(([id, p]) => analyse(id, p, ctx));
    state.byId = Object.fromEntries(state.rows.map(r => [r.id, r]));
  }
  render();
}

let renderQueued = false;
function render() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderStatus();
    if (state.tab === 'kansen') renderKansen();
    if (state.tab === 'flips') renderFlips();
    if (state.tab === 'marge') renderMarge();
    if (state.tab === 'nieuws') renderNews();
    renderDrawer();
  });
}

function renderStatus() {
  const age = state.bazaarTime ? Math.max(0, Math.round((Date.now() - state.bazaarTime) / 1000)) : null;
  const done = state.candidates.filter(id => fresh(id) || state.history[histKey(id)]).length;
  const parts = [];
  parts.push(state.error
    ? `<span class="pill bad"><i></i>${esc(state.error)}</span>`
    : `<span class="pill ${age == null ? '' : 'ok'}"><i></i>${age == null ? 'Bazaar laden…' : `Live · ${age}s geleden`}</span>`);
  if (state.pre.longLoading) parts.push('<span class="pill">Lange historie laden…</span>');
  else if (done < state.candidates.length) parts.push(`<span class="pill">Scannen <b>${done}/${state.candidates.length}</b>…</span>`);
  else if (state.pre.short) parts.push(`<span class="pill">Historie van <b>${new Date(state.pre.generated).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}</b> · ${Object.keys(state.pre.short).length} items</span>`);
  else if (state.pre.failed) parts.push(`<span class="pill"><b>${done}</b> items gescand</span>`);
  else parts.push('<span class="pill">Historie laden…</span>');
  const ctx = context();
  if (ctx.mayor) parts.push(`<span class="pill gold">Mayor <b>${esc(ctx.mayor.name)}</b></span>`);
  $('#status').innerHTML = parts.join('');
}

function visibleRows() {
  const s = state.settings;
  const q = s.search.trim().toLowerCase();
  if (q) {
    return state.rows
      .filter(r => r.instabuy && (r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)))
      .sort((a, b) => (b.hist ? 1 : 0) - (a.hist ? 1 : 0) || b.weeklyCoins - a.weeklyCoins);
  }
  return state.rows.filter(r => r.hist && r.instabuy >= s.minPrice && r.weeklyCoins >= s.minVolume
    && (!s.maxPrice || r.instabuy <= s.maxPrice)
    && (!s.minProfit || (r.hist.profit ?? 0) >= s.minProfit));
}

function renderKansen() {
  const s = state.settings;
  const base = visibleRows();
  const searching = s.search.trim() !== '';
  $('#chips').innerHTML = searching ? '' : CHIPS.map(([key, text, fn]) =>
    `<button class="chip ${s.chip === key ? 'active' : ''}" data-chip="${key}">${text}<span>${base.filter(fn).length}</span></button>`
  ).join('');
  let rows = searching ? base : base.filter((CHIPS.find(c => c[0] === s.chip) || CHIPS[0])[2]);
  if (SORTS[s.sort]) {
    rows.sort(SORTS[s.sort]);
  } else if (!searching) {
    rows.sort((a, b) => {
      if (s.chip === 'duur') return (b.hist?.diff ?? 0) - (a.hist?.diff ?? 0);
      return VERDICTS[a.verdict].rank - VERDICTS[b.verdict].rank || (a.hist?.diff ?? 0) - (b.hist?.diff ?? 0);
    });
  }
  const total = rows.length;
  rows = rows.slice(0, MAX_ROWS);
  const scanning = state.pre.longLoading || (!state.pre.short && !state.pre.failed) || state.candidates.some(id => !fresh(id) && !state.history[histKey(id)]);
  $('#list').innerHTML = rows.length
    ? rows.map(r => `<div class="opp ${state.selected === r.id ? 'sel' : ''}" data-id="${esc(r.id)}">
        <div class="opp-main">
          <div class="opp-name">${esc(r.name)} ${tagsHtml(r)}</div>
          <p>${esc(sentence(r))}</p>
        </div>
        <div class="opp-range">${rangeBar(r)}</div>
        <div class="opp-side">
          ${verdictBadge(r)}
          <div class="now">Nu <b>${coins(r.instabuy)}</b></div>
          ${r.hist && r.hist.profit > 0 && (r.verdict === 'koop' || r.verdict === 'bijna') ? `<div class="profit">${plus(r.hist.profit)} per stuk</div>` : ''}
        </div>
      </div>`).join('')
    : `<div class="empty">${!state.products ? 'Bazaar wordt geladen…' : scanning ? 'Even geduld: de prijshistorie wordt opgehaald…' : 'Niks gevonden met deze filters. Kijk bij "Alles" of zet de korting lager.'}</div>`;
  $('#foot').textContent = state.products
    ? `${total} items${total > MAX_ROWS ? ` (eerste ${MAX_ROWS} getoond)` : ''}. Normaal = de gemiddelde prijs van de laatste ${PERIODS[s.period]}. "Per stuk" = winst na ${TAX * 100}% tax als de prijs terug naar normaal gaat. De historie wordt elk uur bijgewerkt; de prijs van nu elke minuut. Zoeken werkt op alle ${state.rows.length} bazaar-items.`
    : '';
}

function chart(points, opts = {}) {
  if (!points || points.length < 2) return '<p class="dim">Geen data.</p>';
  const W = 660;
  const H = 240;
  const P = { l: 58, r: 14, t: 16, b: 26 };
  const show = state.settings.lines;
  const vals = points.flatMap(p => [show.buy ? p[1] : null, show.sell ? p[2] : null]).filter(v => v != null);
  for (const line of opts.lines || []) vals.push(line.y);
  if (show.buy) for (const e of opts.events || []) vals.push(e.value);
  if (opts.now && show.buy) vals.push(opts.now);
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  const pad = (max - min) * 0.1 || max * 0.05;
  min = Math.max(0, min - pad);
  max += pad;
  const t0 = points[0][0];
  const t1 = points[points.length - 1][0];
  const x = t => P.l + ((t - t0) / (t1 - t0 || 1)) * (W - P.l - P.r);
  const y = v => P.t + (1 - (Math.min(max, Math.max(min, v)) - min) / (max - min || 1)) * (H - P.t - P.b);
  const path = i => points.map((p, k) => `${k ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[i]).toFixed(1)}`).join('');
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  for (let k = 0; k <= 4; k++) {
    const v = min + ((max - min) * k) / 4;
    svg += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="#232938"/><text x="${P.l - 8}" y="${y(v) + 3.5}" text-anchor="end">${coins(v)}</text>`;
  }
  const days = (t1 - t0) / 864e5;
  for (let k = 0; k <= 4; k++) {
    const t = t0 + ((t1 - t0) * k) / 4;
    const d = new Date(t);
    const label = days <= 8
      ? `${d.toLocaleDateString('nl-NL', { weekday: 'short' })} ${String(d.getHours()).padStart(2, '0')}:00`
      : d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', ...(days > 200 ? { year: '2-digit' } : {}) });
    svg += `<text x="${x(t)}" y="${H - 8}" text-anchor="${k === 0 ? 'start' : k === 4 ? 'end' : 'middle'}">${label}</text>`;
  }
  if (show.buy) svg += `<path d="${path(1)}L${x(t1).toFixed(1)},${H - P.b}L${x(t0).toFixed(1)},${H - P.b}Z" fill="rgba(244,193,82,.07)"/>`;
  if (show.sell) svg += `<path d="${path(2)}" fill="none" stroke="#33c9c3" stroke-width="1.6" opacity=".85"/>`;
  if (show.buy) svg += `<path d="${path(1)}" fill="none" stroke="#f4c152" stroke-width="2.2"/>`;
  for (const line of opts.lines || []) {
    svg += `<line x1="${P.l}" x2="${W - P.r}" y1="${y(line.y)}" y2="${y(line.y)}" stroke="${line.color}" stroke-dasharray="5 4" stroke-width="1.3"/>`;
    svg += `<text x="${W - P.r - 4}" y="${y(line.y) - 5}" text-anchor="end" style="fill:${line.color}">${esc(line.label)} ${coins(line.y)}</text>`;
  }
  if (show.buy) {
    for (const e of opts.events || []) {
      svg += `<circle cx="${x(e.t)}" cy="${y(e.value)}" r="4.5" fill="${e.color}" stroke="#0f1219" stroke-width="1.5"/>`;
    }
    if (opts.now) svg += `<circle cx="${x(t1)}" cy="${y(opts.now)}" r="6" fill="none" stroke="#fff" stroke-width="2"/>`;
  }
  state.chartMeta = { points, W, H, P, t0, t1, x, y, show, days };
  svg += `<rect x="${P.l}" y="${P.t}" width="${W - P.l - P.r}" height="${H - P.t - P.b}" fill="transparent"/><g class="hover"></g>`;
  return svg + '</svg>';
}

function chartHover(svg, clientX) {
  const m = state.chartMeta;
  if (!m) return;
  const rect = svg.getBoundingClientRect();
  const vx = ((clientX - rect.left) / rect.width) * m.W;
  const t = m.t0 + ((vx - m.P.l) / (m.W - m.P.l - m.P.r)) * (m.t1 - m.t0);
  let best = 0;
  for (let i = 1; i < m.points.length; i++) if (Math.abs(m.points[i][0] - t) < Math.abs(m.points[best][0] - t)) best = i;
  const p = m.points[best];
  const x = m.x(p[0]);
  const rows = [];
  if (m.show.buy) rows.push(['Kopen', p[1], '#f4c152']);
  if (m.show.sell) rows.push(['Direct verkopen', p[2], '#33c9c3']);
  const d = new Date(p[0]);
  const date = m.days <= 8
    ? d.toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  const bw = 200;
  const bh = 26 + rows.length * 18;
  const bx = x + 14 + bw > m.W - m.P.r ? x - 14 - bw : x + 14;
  const by = m.P.t + 4;
  let g = `<line x1="${x}" x2="${x}" y1="${m.P.t}" y2="${m.H - m.P.b}" stroke="#8a92a6" stroke-dasharray="3 3"/>`;
  for (const [, v, c] of rows) g += `<circle cx="${x}" cy="${m.y(v)}" r="5" fill="${c}" stroke="#0f1219" stroke-width="1.5"/>`;
  g += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="8" fill="#0f1219" stroke="#2f3647"/>`;
  g += `<text x="${bx + 10}" y="${by + 17}" class="tt-date">${esc(date)}</text>`;
  rows.forEach(([label, v, c], k) => {
    g += `<text x="${bx + 10}" y="${by + 36 + k * 18}" class="tt" style="fill:${c}">${label}: ${coins(v)}</text>`;
  });
  svg.querySelector('.hover').innerHTML = g;
}

function periodButtons() {
  return `<div class="periods">${Object.entries(PERIODS).map(([k, v]) =>
    `<button data-period="${k}" class="${String(state.settings.period) === k ? 'active' : ''}">${v}</button>`).join('')}</div>`;
}

function stat(label, value, sub = '') {
  return `<div class="stat"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
}

function renderDrawer() {
  const drawer = $('#drawer');
  const r = state.selected && state.byId[state.selected];
  drawer.hidden = !r;
  $('#scrim').hidden = !r;
  if (!r) return;
  const scroll = drawer.scrollTop;
  const h = r.hist;
  const raw = state.history[histKey(r.id)];
  const p = PERIODS[state.settings.period];
  let html = `<div class="dr-head"><div><h2>${esc(r.name)}</h2>${verdictBadge(r)} ${tagsHtml(r)}</div><button class="x" data-close title="Sluiten">×</button></div>`;
  html += `<p class="headline">${esc(sentence(r))}</p>`;
  html += periodButtons();
  if (h && state.settings.period > 7 && h.spanDays < state.settings.period * 0.8) {
    html += `<p class="note">Van dit item is maar ${Math.max(1, Math.round(h.spanDays))} dagen historie: het bestaat nog niet zo lang. Daarom ziet de grafiek er bij langere periodes hetzelfde uit.</p>`;
  }
  if (h) {
    html += rangeBar(r, true);
    html += chart(h.points, {
      now: r.instabuy,
      lines: [{ y: h.normal, label: 'normaal', color: '#b796ff' }],
      events: h.dips.events.map(e => ({ t: e.t, value: Math.max(e.value, 0), color: '#3ad08f' })),
    });
    const show = state.settings.lines;
    html += `<div class="legend"><button class="lg ${show.buy ? '' : 'off'}" data-line="buy"><i style="background:#f4c152"></i>Kopen (insta-buy)</button><button class="lg ${show.sell ? '' : 'off'}" data-line="sell"><i style="background:#33c9c3"></i>Direct verkopen (insta-sell)</button><span><i style="background:#b796ff"></i>Normaal</span>${h.dips.events.length && show.buy ? '<span><i style="background:#3ad08f"></i>Eerdere dips</span>' : ''}${show.buy ? '<span><i class="ring"></i>Nu</span>' : ''}</div>
    <p class="hint">Ga met je muis over de grafiek (of tik erop) voor de datum en prijs. Klik op een lijn hierboven om hem aan of uit te zetten.</p>`;
    if (h.warnings.length) html += `<div class="warn"><b>Pas op</b><ul>${h.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>`;
    html += `<h3>Zo flip je hem</h3><ol class="steps">
      <li><b>Kopen:</b> direct voor <b>${coins(r.instabuy)}</b>${r.spread != null && r.spread > 0.1
        ? `. Een buy order heeft hier weinig zin: de hoogste staat op <b>${coins(r.instasell)}</b> (${percent(r.spread)} lager) en wordt bijna nooit gevuld.`
        : `, of goedkoper met een buy order rond <b>${coins(r.instasell)}</b> (dan moet je even wachten).`}</li>
      <li><b>Wachten</b> tot hij weer rond de normale prijs van <b>${coins(h.normal)}</b> staat. Zet hem bij <i>Mijn flips</i>, dan krijg je een melding.</li>
      <li><b>Verkopen:</b> zet een sell offer rond <b>${coins(Math.max(h.normal, r.instabuy || 0))}</b>.</li>
    </ol>`;
    html += h.profit > 0
      ? `<p class="gain">Winst als hij terug naar normaal gaat: <b>${plus(h.profit)} per stuk</b> na tax.</p>`
      : `<p class="gain dim">Hij staat nu niet onder normaal, dus terug naar normaal levert niks op.</p>`;
    const news = (state.newsIndex[r.id] || []).slice().sort((a, b) => b.date - a.date);
    if (news.length) {
      html += `<h3>Wat zeggen de patch notes?</h3>${news.map(n => `<div class="news-item"><time>${new Date(n.date).toLocaleDateString('nl-NL')}</time><h3>${esc(n.title)}</h3>${n.snips?.[r.id] ? `<blockquote>${esc(n.snips[r.id])}</blockquote>` : ''}<div class="src"><a href="${n.wiki}" target="_blank" rel="noopener">Wiki</a>${n.forum ? `<a href="${n.forum}" target="_blank" rel="noopener">Forum</a>` : ''}</div></div>`).join('')}`;
    }
  } else if (raw?.error) {
    html += `<p class="dim">Prijshistorie kon niet geladen worden (${esc(raw.error)}).</p>`;
  } else {
    html += '<p class="dim">Prijshistorie laden…</p>';
  }

  html += state.buyForm
    ? `<form class="buyform" id="buyform">
        <label>Hoeveel gekocht<input name="amount" inputmode="numeric" value="1" required></label>
        <label>Prijs per stuk<input name="price" inputmode="decimal" value="${coins(r.instabuy)}" required></label>
        <label>Melding bij<input name="target" inputmode="decimal" value="${coins(defaultTarget(r, r.instabuy))}" required></label>
        <button type="submit" class="primary">Opslaan</button><button type="button" data-cancel>Annuleren</button>
      </form>`
    : `<button class="primary big" data-buy>Ik heb dit gekocht</button>`;

  html += `<details class="more"><summary>Meer details</summary>
    <div class="links">
      <a href="https://bazaartracker.com/product/${encodeURIComponent(r.id.toLowerCase())}" target="_blank" rel="noopener">Bazaartracker</a>
      <a href="https://sky.coflnet.com/item/${encodeURIComponent(r.id)}" target="_blank" rel="noopener">Coflnet</a>
      <button data-copy="/bz ${esc(r.name)}">Kopieer /bz ${esc(r.name)}</button>
    </div>
    <div class="stats">
      ${stat('Kopen (insta-buy)', coins(r.instabuy), 'laagste sell offer')}
      ${stat('Direct verkopen', coins(r.instasell), 'hoogste buy order')}
      ${stat('Gehandeld per week', coins(r.weeklyCoins), `${coins(r.weeklyUnits)} stuks`)}
      ${stat('Vraag / aanbod', `${coins(r.demand)} / ${coins(r.supply)}`, 'stuks in buy orders / sell offers')}
      ${r.npc ? stat('NPC-prijs', coins(r.npc), 'lager dan dit zakt hij bijna nooit') : ''}
      ${h && h.trend != null ? stat('Trend', `${h.trend > 0 ? '+' : '−'}${percent(h.trend)}`, 'per maand') : ''}
    </div>
    ${r.tags.length ? `<ul class="why">${r.tags.map(t => `<li><span class="tag tag-${t.key}">${esc(t.text)}</span> ${esc(t.why)}</li>`).join('')}</ul>` : ''}
    <p class="dim small">Periode: ${p}. Normaal = gemiddelde (mediaan) koopprijs in die periode.</p>
  </details>`;
  const open = drawer.querySelector('details.more')?.open;
  drawer.innerHTML = html;
  if (open) drawer.querySelector('details.more').open = true;
  drawer.scrollTop = scroll;
}

function defaultTarget(r, price) {
  const normal = r?.hist?.normal;
  return normal && normal > price * 1.05 ? normal : price * 1.3;
}

function flipStatus(f) {
  const r = state.byId[f.id];
  if (!r || !r.instabuy) return { r, known: false };
  const offer = r.instabuy;
  const instant = r.instasell || 0;
  const perOffer = offer * (1 - TAX) - f.price;
  const perInstant = instant * (1 - TAX) - f.price;
  const reached = offer >= f.target;
  const progress = Math.max(0, Math.min(1, (offer - f.price) / (f.target - f.price || 1)));
  return { r, known: true, offer, instant, perOffer, perInstant, reached, progress };
}

function renderFlips() {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  $('#notify').innerHTML = perm === 'granted'
    ? '<span class="ok-text">Meldingen staan aan.</span> Je krijgt er een zolang deze pagina open staat (een tabblad op de achtergrond is genoeg).'
    : perm === 'unsupported'
      ? 'Je browser ondersteunt geen meldingen; je ziet het dan alleen hier op de pagina.'
      : '<button class="primary" data-notify>Meldingen aanzetten</button> Dan krijg je een melding als een item je doelprijs haalt, zolang deze pagina open staat.';
  const list = state.flips.map((f, i) => ({ f, i, s: flipStatus(f) }));
  $('#flips').innerHTML = list.length
    ? list.map(({ f, i, s }) => {
      const name = nameOf(f.id);
      if (!s.known) return `<div class="flip"><div class="flip-head"><b>${f.amount}× ${esc(name)}</b><button class="link" data-remove="${i}">Verwijderen</button></div><p class="dim">Prijs laden…</p></div>`;
      return `<div class="flip ${s.reached ? 'reached' : ''}">
        <div class="flip-head"><b data-id="${esc(f.id)}">${f.amount}× ${esc(name)}</b><span class="verdict ${s.reached ? 'v-koop' : 'v-normaal'}">${s.reached ? 'Doel gehaald: verkoop nu!' : 'Wachten'}</span></div>
        <div class="flip-grid">
          ${stat('Gekocht voor', coins(f.price), `per stuk · ${dateNl(f.date)}`)}
          ${stat('Nu (sell offer)', coins(s.offer), `direct verkopen: ${coins(s.instant)}`)}
          ${stat('Winst nu', `<span class="${s.perOffer >= 0 ? 'pos' : 'neg'}">${plus(s.perOffer * f.amount)}</span>`, `${plus(s.perOffer)} per stuk na tax`)}
          ${stat('Melding bij', coins(f.target), s.reached ? 'gehaald' : `nog ${percent(f.target / s.offer - 1)} te gaan`)}
        </div>
        <div class="progress"><i style="width:${s.progress * 100}%"></i></div>
        <div class="flip-actions"><button class="link" data-edit="${i}">Doelprijs aanpassen</button><button class="link" data-remove="${i}">Verkocht / verwijderen</button></div>
      </div>`;
    }).join('')
    : '<div class="empty">Nog niks toegevoegd. Klik bij een item op <b>Ik heb dit gekocht</b>, of vul hierboven iets in.</div>';
}

function renderMarge() {
  const s = state.settings;
  const q = s.search.trim().toLowerCase();
  const rows = state.rows
    .filter(r => r.instabuy && r.instasell && r.margin > 0 && r.spread <= 0.2 && r.weeklyCoins >= s.minVolume && r.instabuy >= s.minPrice && (!q || r.name.toLowerCase().includes(q)))
    .sort((a, b) => b.profitHour - a.profitHour)
    .slice(0, 150);
  $('#marge tbody').innerHTML = rows.length
    ? rows.map(r => `<tr data-id="${esc(r.id)}">
        <td><div class="item">${esc(r.name)}</div></td>
        <td>${coins(r.instasell)}</td>
        <td>${coins(r.instabuy)}</td>
        <td class="pos">${plus(r.margin)}</td>
        <td>${percent(r.marginPct)}</td>
        <td>${coins(r.profitHour)}</td>
        <td>${coins(r.weeklyCoins)}</td>
      </tr>`).join('')
    : `<tr><td colspan="7" class="empty">${state.products ? 'Niks gevonden.' : 'Bazaar wordt geladen…'}</td></tr>`;
}

function renderNews() {
  const e = state.election;
  let side = '';
  if (e?.mayor) {
    const m = e.mayor;
    side += `<div class="card"><p class="sub">Huidige mayor</p><h2>${esc(m.name)}</h2>
      ${(m.perks || []).map(p => `<div class="perk"><b>${esc(p.name)}</b><span>${esc((p.description || '').replace(/§./g, ''))}</span></div>`).join('')}
      ${m.minister ? `<p class="sub" style="margin-top:14px">Minister</p><h2>${esc(m.minister.name)}</h2><div class="perk"><b>${esc(m.minister.perk?.name || '')}</b><span>${esc((m.minister.perk?.description || '').replace(/§./g, ''))}</span></div>` : ''}
    </div>`;
  }
  const cands = (e?.current?.candidates || []).slice().sort((a, b) => (b.votes || 0) - (a.votes || 0));
  if (cands.length) {
    const total = cands.reduce((s, c) => s + (c.votes || 0), 0) || 1;
    side += `<div class="card"><p class="sub">Verkiezing jaar ${e.current.year}</p><h2>Stand</h2>
      ${cands.map(c => `<div class="cand"><span>${esc(c.name)}</span><span class="bar"><i style="width:${((c.votes || 0) / total) * 100}%"></i></span><em>${percent((c.votes || 0) / total)}</em></div>`).join('')}
    </div>`;
  }
  $('#mayor').innerHTML = side || '<div class="card"><p class="sub">Mayor-info laden…</p></div>';
  if (state.newsStatus === 'laden') {
    $('#news').innerHTML = '<div class="news-item"><p>Patch notes laden…</p></div>';
    return;
  }
  if (state.newsStatus === 'fout' || !state.news.length) {
    $('#news').innerHTML = `<div class="news-item"><p>${state.newsStatus === 'fout' ? 'Patch notes konden niet geladen worden van de wiki.' : `Geen patch notes in de laatste ${NEWS_DAYS} dagen.`}</p></div>`;
    return;
  }
  $('#news').innerHTML = state.news.map(n => {
    const chips = n.items.map(id => state.byId[id]).filter(Boolean)
      .sort((a, b) => b.weeklyCoins - a.weeklyCoins)
      .slice(0, 24)
      .map(r => `<span class="itemchip" data-id="${esc(r.id)}">${esc(r.name)} <em>${coins(r.instabuy)}</em></span>`)
      .join('');
    return `<article class="news-item">
      <time>${new Date(n.date).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</time>
      <h3>${esc(n.title)}</h3>
      ${n.description ? `<p>${esc(n.description)}</p>` : ''}
      ${chips ? `<div>${chips}</div>` : '<p class="dim">Geen bazaar-items genoemd.</p>'}
      <div class="src"><a href="${n.wiki}" target="_blank" rel="noopener">Lees op de wiki</a>${n.forum ? `<a href="${n.forum}" target="_blank" rel="noopener">Hypixel forum</a>` : ''}</div>
    </article>`;
  }).join('');
}

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 12000);
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.18].forEach(delay => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, ctx.currentTime + delay);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.15);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + delay);
      o.stop(ctx.currentTime + delay + 0.16);
    });
  } catch {
    return;
  }
}

function checkFlips() {
  let changed = false;
  let reached = 0;
  for (const f of state.flips) {
    const s = flipStatus(f);
    if (!s.known) continue;
    if (s.reached) reached++;
    if (s.reached && !f.notified) {
      const name = nameOf(f.id);
      const title = `${name}: doel gehaald!`;
      const body = `Je kocht ${f.amount}× voor ${coins(f.price)}. Nu ${coins(s.offer)} (${plus(s.perOffer)} per stuk, ${plus(s.perOffer * f.amount)} totaal na tax). Verkoop nu of zet een sell offer.`;
      toast(`${title} ${body}`);
      beep();
      if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
      f.notified = true;
      changed = true;
    } else if (!s.reached && f.notified && s.offer < f.target * 0.97) {
      f.notified = false;
      changed = true;
    }
  }
  document.title = reached ? `(${reached}) Verkopen! · Bazaar Scanner` : 'Bazaar Scanner · Hypixel SkyBlock';
  if (changed) save('bzs-flips', state.flips);
}

function addFlip(id, amount, price, target) {
  state.flips.push({ id, amount, price, target, date: Date.now(), notified: false });
  save('bzs-flips', state.flips);
  if (!fresh(id)) {
    enqueue(id, true);
    pump();
  }
  checkFlips();
  render();
}

function openItem(id) {
  state.selected = id;
  state.buyForm = false;
  if (!fresh(id)) {
    enqueue(id, true);
    pump();
  }
  render();
}

function saveSettings() {
  save('bzs-settings', state.settings);
}

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x.dataset.tab === tab));
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.id === `tab-${tab}`));
  render();
}

function setPeriod(period) {
  state.settings.period = Number(period);
  $('#period').value = String(period);
  saveSettings();
  recompute();
  scheduleHistory();
  if (state.selected && !fresh(state.selected)) {
    enqueue(state.selected, true);
    pump();
  }
}

function bindControls() {
  const s = state.settings;
  $('#period').value = String(s.period);
  $('#discount').value = String(s.discount);
  $('#sort').value = s.sort;
  $('#minPrice').value = coins(s.minPrice);
  $('#minVolume').value = coins(s.minVolume);
  $('#search').value = s.search;

  $('#period').addEventListener('change', e => setPeriod(e.target.value));
  $('#discount').addEventListener('change', e => { s.discount = Number(e.target.value); saveSettings(); recompute(); });
  $('#sort').addEventListener('change', e => { s.sort = e.target.value; saveSettings(); render(); });
  const onCoins = (el, key) => el.addEventListener('change', () => {
    const v = parseCoins(el.value);
    if (v != null) s[key] = v;
    el.value = coins(s[key]);
    saveSettings();
    recompute();
    scheduleHistory();
  });
  onCoins($('#minPrice'), 'minPrice');
  onCoins($('#minVolume'), 'minVolume');
  const onOptional = (el, key) => {
    el.value = s[key] ? coins(s[key]) : '';
    el.addEventListener('change', () => {
      const v = el.value.trim() ? parseCoins(el.value) : 0;
      if (v != null) s[key] = v;
      el.value = s[key] ? coins(s[key]) : '';
      saveSettings();
      render();
    });
  };
  onOptional($('#minProfit'), 'minProfit');
  onOptional($('#maxPrice'), 'maxPrice');
  $('#search').addEventListener('input', e => { s.search = e.target.value; saveSettings(); render(); });
  $('#chips').addEventListener('click', e => {
    const b = e.target.closest('[data-chip]');
    if (!b) return;
    s.chip = b.dataset.chip;
    saveSettings();
    $('#list').scrollTop = 0;
    render();
  });
  for (const sel of ['#list', '#news', '#marge tbody', '#flips']) {
    $(sel).addEventListener('click', e => {
      if (e.target.closest('button, a')) return;
      const el = e.target.closest('[data-id]');
      if (el) openItem(el.dataset.id);
    });
  }
  document.querySelector('.tabs').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) setTab(b.dataset.tab);
  });
  const close = () => { state.selected = null; render(); };
  $('#scrim').addEventListener('click', close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  $('#drawer').addEventListener('pointermove', e => {
    const svg = e.target.closest('svg.chart');
    if (svg) chartHover(svg, e.clientX);
    else document.querySelectorAll('.chart .hover').forEach(g => { g.innerHTML = ''; });
  });
  $('#drawer').addEventListener('pointerdown', e => {
    const svg = e.target.closest('svg.chart');
    if (svg) chartHover(svg, e.clientX);
  });
  $('#drawer').addEventListener('click', e => {
    if (e.target.closest('[data-close]')) close();
    const line = e.target.closest('[data-line]');
    if (line) {
      const key = line.dataset.line;
      const other = key === 'buy' ? 'sell' : 'buy';
      if (!(s.lines[key] && !s.lines[other])) {
        s.lines = { ...s.lines, [key]: !s.lines[key] };
        saveSettings();
        render();
      }
    }
    const period = e.target.closest('[data-period]');
    if (period) setPeriod(period.dataset.period);
    if (e.target.closest('[data-buy]')) { state.buyForm = true; render(); }
    if (e.target.closest('[data-cancel]')) { state.buyForm = false; render(); }
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      navigator.clipboard?.writeText(copy.dataset.copy).then(() => { copy.textContent = 'Gekopieerd!'; }).catch(() => {});
    }
  });
  $('#drawer').addEventListener('submit', e => {
    e.preventDefault();
    const form = new FormData(e.target);
    const amount = Math.round(parseCoins(form.get('amount')) || 0);
    const price = parseCoins(form.get('price'));
    const target = parseCoins(form.get('target'));
    if (!amount || !price || !target) return;
    const id = state.selected;
    addFlip(id, amount, price, target);
    state.buyForm = false;
    state.selected = null;
    setTab('flips');
    toast(`${amount}× ${nameOf(id)} toegevoegd aan Mijn flips.`);
  });
  $('#addflip').addEventListener('submit', e => {
    e.preventDefault();
    const form = new FormData(e.target);
    const name = String(form.get('item')).trim().toLowerCase();
    const row = state.rows.find(r => r.name.toLowerCase() === name || r.id.toLowerCase() === name);
    if (!row) {
      toast('Item niet gevonden. Kies er een uit de lijst.');
      return;
    }
    const amount = Math.round(parseCoins(form.get('amount')) || 0);
    const price = parseCoins(form.get('price')) || row.instabuy;
    const target = parseCoins(form.get('target')) || defaultTarget(row, price);
    if (!amount) return;
    addFlip(row.id, amount, price, target);
    e.target.reset();
  });
  $('#addflip input[name="item"]').addEventListener('focus', () => {
    const list = $('#itemnames');
    if (!list.children.length && state.rows.length) {
      list.innerHTML = state.rows.filter(r => r.instabuy).map(r => `<option value="${esc(r.name)}">`).join('');
    }
  });
  $('#tab-flips').addEventListener('click', e => {
    if (e.target.closest('[data-notify]')) Notification.requestPermission().then(() => render());
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      state.flips.splice(Number(rm.dataset.remove), 1);
      save('bzs-flips', state.flips);
      checkFlips();
      render();
    }
    const edit = e.target.closest('[data-edit]');
    if (edit) {
      const f = state.flips[Number(edit.dataset.edit)];
      const v = parseCoins(prompt(`Bij welke prijs wil je een melding voor ${nameOf(f.id)}?`, coins(f.target)) || '');
      if (v) {
        f.target = v;
        f.notified = false;
        save('bzs-flips', state.flips);
        checkFlips();
        render();
      }
    }
  });
}

async function init() {
  bindControls();
  render();
  await Promise.all([loadItems(), loadElection(), loadPre('short')]);
  await loadBazaar();
  loadNews();
  setInterval(loadBazaar, 60 * 1000);
  setInterval(loadElection, 10 * 60 * 1000);
  setInterval(loadNews, 30 * 60 * 1000);
  setInterval(() => { loadPre('short').then(recompute); state.pre.long = null; }, 60 * 60 * 1000);
  setInterval(renderStatus, 5000);
}

init();
