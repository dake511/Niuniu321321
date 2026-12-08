// 低端影视 — Local JS spider（CatPaw）
// 来源：TVBox py ~/workspace/goals/tvbox-configs-for-ok/files/tvbox-upload/diduan.py（236 行）
// 数据源：低端影视官方静态离线镜像 https://ddys.lat/data/（不用登录、不用签名、无加密）
//   /data/manifest.json -> {totalMovies, chunkSize, totalChunks, generated}
//   /data/list.json     -> [{id, ti, yr, rt, rg, tp}] 全量轻量列表（id 倒序，越大越新）
//   /data/search.json   -> [{id, t, y, r, v}] 全量搜索索引
//   /data/id-map.json   -> {id: chunkNum}
//   /data/movies-N.json -> [{id, ti, te, sl, yr, rt, rg, tp, tn, dr, ac,
//                            ge, in, ol, dl, ua}] 每 chunk 500 条
// 播放地址在详情的 ol[] 里：单集 ol[].u 就是 m3u8 直链；剧集 ol[].u 是
// “第01集$URL#第02集$URL#...”，每条 ol 是一条播放线路。dl[] 是网盘下载链接，
// 播不了，不展示。镜像不含封面图 URL。
//
// 注意：镜像是 2026-08-15 的快照，数据滞后；且播放链接大多已失效
// （2026-11-28 抽测 46 条 m3u8 只有 5 条返回 200），能播多少以实测为准。
import axios from 'axios';

const KEY = 'diduan';
const NAME = '低端影视';
const HOST = 'https://ddys.lat';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const PAGE_SIZE = 24;
const CACHE_TTL = 15 * 60 * 1000; // 15 分钟，与 py 的 CACHE_TTL 一致

const TYPE_NAME = { movie: '电影', series: '剧集', anime: '动漫', variety: '综艺' };

const HEADERS = {
  'User-Agent': UA,
  Referer: HOST + '/',
  Accept: 'application/json,text/plain,*/*',
};

const CATEGORIES = [
  { type_id: 'movie', type_name: '电影' },
  { type_id: 'series', type_name: '剧集' },
  { type_id: 'anime', type_name: '动漫' },
  { type_id: 'variety', type_name: '综艺' },
];

// 进程内缓存（与 py 的 _list/_search/_idmap/_chunks 对应）
let listCache = null;
let listAt = 0;
let searchCache = null;
let searchAt = 0;
let idmapCache = null;
const chunkCache = new Map();

function bodyOf(req) {
  return req?.body || {};
}

function pageOf(value) {
  const page = Number.parseInt(value, 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

function clean(s) {
  let out = String(s || '').replace(/<[^>]*>/g, '');
  out = out.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#8217;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return out.replace(/\s+/g, ' ').trim();
}

async function fetchJson(path) {
  try {
    const res = await axios.get(HOST + path, { headers: HEADERS, timeout: 15000 });
    if (res.status !== 200) return null;
    return res.data;
  } catch {
    return null;
  }
}

async function getList() {
  const now = Date.now();
  if (listCache && now - listAt < CACHE_TTL) return listCache;
  const arr = await fetchJson('/data/list.json');
  if (arr) {
    listCache = arr;
    listAt = now;
  }
  return listCache || [];
}

async function getSearch() {
  const now = Date.now();
  if (searchCache && now - searchAt < CACHE_TTL) return searchCache;
  const arr = await fetchJson('/data/search.json');
  if (arr) {
    searchCache = arr;
    searchAt = now;
  }
  return searchCache || [];
}

async function getIdmap() {
  if (idmapCache === null) idmapCache = (await fetchJson('/data/id-map.json')) || {};
  return idmapCache;
}

async function getChunk(n) {
  if (!chunkCache.has(n)) {
    chunkCache.set(n, (await fetchJson(`/data/movies-${n}.json`)) || []);
  }
  return chunkCache.get(n);
}

async function findById(vid) {
  let id;
  try {
    id = parseInt(vid, 10);
  } catch {
    return null;
  }
  if (!Number.isFinite(id)) return null;
  const chunk = (await getIdmap())[String(id)];
  if (!chunk) return null;
  const arr = await getChunk(chunk);
  for (const m of arr) {
    try {
      if (parseInt(m?.id, 10) === id) return m;
    } catch {
      continue;
    }
  }
  return null;
}

function card(x) {
  const tp = x?.tp || 'movie';
  const title = x?.ti || x?.t || '';
  const rating = x?.rt || x?.v || '';
  const region = x?.rg || x?.r || '';
  const remarks = [
    rating ? '★ ' + String(rating) : '',
    region,
    TYPE_NAME[tp] || '',
    String(x?.yr || x?.y || ''),
  ].filter(Boolean).join(' · ');
  return {
    vod_id: String(x?.id),
    vod_name: title,
    vod_pic: '',
    vod_year: String(x?.yr || x?.y || ''),
    vod_area: region,
    vod_remarks: remarks,
  };
}

async function init() {
  return {};
}

async function home() {
  const items = (await getList()).slice(0, PAGE_SIZE).map(card);
  return { class: CATEGORIES, list: items, filters: {} };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const tid = String(body.id || body.tid || 'movie');
  const page = pageOf(body.page);
  const allItems = (await getList()).filter((x) => x?.tp === tid);
  const total = allItems.length;
  const pagecount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const start = (page - 1) * PAGE_SIZE;
  const items = allItems.slice(start, start + PAGE_SIZE).map(card);
  return { page, pagecount, limit: items.length, total, list: items };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const page = pageOf(body.page);
  const q = String(body.wd || '').trim().toLowerCase();
  if (!q) return { page, pagecount: page, limit: 0, total: 0, list: [] };
  const hits = [];
  for (const it of await getSearch()) {
    if (String(it?.t || '').toLowerCase().includes(q)) {
      hits.push(card(it));
      if (hits.length >= 50) break;
    }
  }
  return { page, pagecount: page, limit: hits.length, total: hits.length, list: hits };
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const list = [];
  for (const rawId of ids.filter(Boolean)) {
    const m = await findById(rawId);
    if (!m) continue;
    const tp = m.tp || 'movie';
    let title = m.ti || '';
    if (m.te) title = title + ' (' + m.te + ')';
    const vod = {
      vod_id: String(m.id),
      vod_name: title,
      vod_pic: '',
      vod_year: String(m.yr || ''),
      vod_area: m.rg || '',
      vod_remarks: m.rt ? '★ ' + String(m.rt) : '',
      vod_actor: m.ac || '',
      vod_director: m.dr || '',
      vod_content: clean(m.in || '') || title,
    };
    if (m.ge) vod.vod_type = m.ge.join(',');
    const ol = m.ol || [];
    const flags = [];
    const urls = [];
    ol.forEach((s, i) => {
      if (!s || !s.u) return;
      const name = s.n || ('线路' + (i + 1));
      let u = s.u;
      if (!u.includes('$') && !u.includes('#')) u = '正片$' + u;
      flags.push(name);
      urls.push(u);
    });
    if (flags.length) {
      vod.vod_play_from = flags.join('$$$');
      vod.vod_play_url = urls.join('$$$');
    }
    list.push(vod);
  }
  return { list };
}

async function play(reqIn) {
  // id 就是 m3u8 直链（CatPaw 把 vod_play_url 里 $ 右边部分传进来）
  const url = String(bodyOf(reqIn).id || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    return { parse: 0, url: '', message: '未提取到直链' };
  }
  return {
    parse: 0,
    url,
    header: { 'User-Agent': UA, Referer: HOST + '/' },
  };
}

export default function createSpider(name, config) {
  return {
    meta: { key: KEY, name: NAME, type: 3 },
    api: async (fastify) => {
      fastify.post('/init', init);
      fastify.post('/home', home);
      fastify.post('/category', category);
      fastify.post('/detail', detail);
      fastify.post('/play', play);
      fastify.post('/search', search);
    },
    check: async () => true,
  };
}
