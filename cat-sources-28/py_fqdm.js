// 番茄动漫 — Local JS spider (CatPaw)
// py 源码: https://clun.top/py/fqdm.py (248 行, 普通 HTML 抓取, 无加密)
// 站点: https://www.fqdm.cc
// 播放: 详情页播放链接 /index.php/vod/play/id/{vid}/sid/{sid}/nid/{nid}.html,
//      播放页内 player_aaaa JSON {url, encrypt}; encrypt 0=原文, 1=url 解码,
//      2=base64 解码后再 url 解码。直链 (m3u8/mp4/flv/mkv/ts) 才 parse:0,
//      提取失败返回空 url + message, 绝不伪造 parse:1。
import axios from 'axios';
import { load } from 'cheerio';

const KEY = 'py_fqdm';
const NAME = '番茄动漫';
const HOST = 'https://www.fqdm.cc';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, Referer: HOST + '/' };
const PLAY_HEADERS = { 'User-Agent': UA, Referer: HOST + '/', Accept: '*/*' };
const CATEGORIES = [
  { type_id: '1', type_name: '日韩动漫' },
  { type_id: '2', type_name: '国产动漫' },
  { type_id: '3', type_name: '港台动漫' },
  { type_id: '4', type_name: '欧美动漫' },
  { type_id: '5', type_name: '动漫综合' },
];

function bodyOf(req) { return req?.body || {}; }
function pageOf(v) { const p = Number.parseInt(v, 10); return Number.isFinite(p) && p > 0 ? p : 1; }
function extendOf(req) { const b = bodyOf(req); return b.filters || b.extend || b.ext || b.filter || {}; }

function fix(u) {
  if (!u) return '';
  const s = String(u).trim();
  if (!s) return '';
  if (s.startsWith('//')) return 'https:' + s;
  if (s.startsWith('/')) return HOST + s;
  return s;
}

async function getHtml(url) {
  try {
    const { data } = await axios.get(url, { headers: HEADERS, timeout: 15000, responseType: 'text' });
    return String(data || '');
  } catch {
    return '';
  }
}

function cleanText(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

// 对应 py _parseList: 找 /vod/detail/id/ 链接, 去重, 取名/图/备注
function parseList(html) {
  if (!html) return [];
  const $ = load(html);
  const items = [];
  const seen = new Set();
  $('a[href*="/vod/detail/id/"]').each((_, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    const m = href.match(/\/detail\/id\/(\d+)/);
    if (!m || seen.has(m[1])) return;
    let name = (a.attr('title') || '').trim();
    if (!name) name = a.find('strong').first().text().trim();
    if (!name) name = a.parent().find('.module-card-item-title').first().text().trim();
    const txt = cleanText(a.text());
    if (!name) name = txt;
    // py: 跳过 h1/h2 祖先里的链接 (标题本身)
    if (!name || a.parents('h1,h2').length > 0) return;
    seen.add(m[1]);
    let pic = a.find('img').attr('data-original') || a.find('img').attr('data-src') || a.find('img').attr('src') || '';
    if (!pic || /load\.gif|errorpic/i.test(pic)) {
      const anc = a.parents().slice(0, 2).find('img').first();
      pic = anc.attr('data-original') || anc.attr('data-src') || anc.attr('src') || '';
    }
    if (/load\.gif|errorpic/i.test(pic || '')) pic = '';
    let remark = a.find('.module-item-note').first().text().trim();
    if (!remark) remark = txt.replace(name, '').replace(/豆瓣:[\d.]+分|^\d+\s*/, '').trim();
    items.push({ vod_id: m[1], vod_name: name, vod_pic: fix(pic), vod_remarks: remark });
  });
  return items;
}

async function init() { return {}; }

async function home() {
  return { class: CATEGORIES, filters: {}, list: parseList(await getHtml(HOST + '/')) };
}

async function homeVod() {
  return { list: parseList(await getHtml(HOST + '/')) };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const tid = String(body.id || body.tid || '1');
  const pg = pageOf(body.page ?? body.pg);
  void extendOf(reqIn); // py 不用筛选参数, 但保留兼容入口
  const url = pg === 1
    ? `${HOST}/index.php/vod/type/id/${tid}.html`
    : `${HOST}/index.php/vod/type/id/${tid}/page/${pg}.html`;
  const list = parseList(await getHtml(url));
  // py 原样: pagecount 固定 1, total 999
  return { page: pg, pagecount: 1, limit: list.length || 20, total: 999, list };
}

// 对应 py _episodes: 按 sid 分线路, 每集 "集名$播放页地址"
function episodes($) {
  let nodes = $('.module-play-list-link').toArray();
  if (!nodes.length) {
    nodes = $('a[href*="/vod/play/id/"]').toArray().filter((el) => {
      const cls = $(el).attr('class') || '';
      return !/tab-item|swiper-slide/.test(cls);
    });
  }
  const sidOrder = [];
  const playMap = {};
  const seen = new Set();
  for (const el of nodes) {
    const a = $(el);
    const href = a.attr('href') || '';
    const m = href.match(/\/play\/id\/\d+\/sid\/(\d+)\/nid\/(\d+)/);
    if (!m) continue;
    const sid = m[1];
    const nid = m[2];
    if (seen.has(sid + ':' + nid)) continue;
    let title = a.find('span').text().replace(/\s+/g, '');
    if (!title) title = a.text().replace(/\s+/g, '');
    if (!title || /立即播放|立刻播放/.test(title)) continue;
    seen.add(sid + ':' + nid);
    if (!playMap[sid]) { playMap[sid] = []; sidOrder.push(sid); }
    playMap[sid].push(`${title}$${fix(href)}`);
  }
  return { sidOrder, playMap };
}

// 对应 py _sourceNames: tab 文本按 sid 对应, 无 href 的按顺序补
function sourceNames($, sidOrder) {
  const nameMap = {};
  const noHref = [];
  $('.tab-item').each((_, el) => {
    const t = $(el);
    const txt = t.text().replace(/\s+/g, '');
    if (!txt) return;
    const m = (t.attr('href') || '').match(/\/sid\/(\d+)\//);
    if (m) {
      if (!nameMap[m[1]]) nameMap[m[1]] = txt;
    } else if (!noHref.includes(txt)) {
      noHref.push(txt);
    }
  });
  const rest = sidOrder.filter((s) => !(s in nameMap));
  rest.forEach((s, i) => { if (i < noHref.length) nameMap[s] = noHref[i]; });
  return sidOrder.map((s) => nameMap[s] || `线路${s}`);
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const list = [];
  for (const rawId of ids.filter(Boolean)) {
    const vid = String(rawId).split('/').pop().replace(/\.html$/, '');
    const html = await getHtml(`${HOST}/index.php/vod/detail/id/${vid}.html`);
    if (!html) continue;
    const $ = load(html);
    const name = cleanText($('h1').first().text());
    let pic = '';
    const picM = html.match(/vod_pic\s*=\s*'([^']+)'/) || html.match(/vod_image\s*=\s*'([^']+)'/);
    pic = (picM && picM[1]) || '';
    if (!pic) {
      pic = $('.module-item-pic img').first().attr('data-original')
        || $('img.lazyload').first().attr('data-original')
        || $('meta[property="og:image"]').attr('content') || '';
    }
    let desc = '';
    const descM = html.match(/vod_content\s*=\s*'([^']+)'/);
    if (descM) {
      try { desc = Buffer.from(descM[1], 'base64').toString('utf8').trim(); } catch { desc = ''; }
    }
    if (!desc) desc = $('meta[name="description"]').attr('content') || '';
    const year = $('.module-info-tag-link a[href*="/year/"]').first().text().trim();
    const area = $('.module-info-tag-link a[href*="/area/"]').first().text().trim();
    const { sidOrder, playMap } = episodes($);
    const froms = sourceNames($, sidOrder);
    const urls = sidOrder.map((s) => playMap[s].join('#'));
    list.push({
      vod_id: vid,
      vod_name: name,
      vod_pic: fix(pic),
      vod_year: year,
      vod_area: area,
      vod_content: desc,
      vod_play_from: froms.join('$$$'),
      vod_play_url: urls.join('$$$'),
    });
  }
  return { list };
}

function playHeadersFor(u) {
  const headers = { ...PLAY_HEADERS };
  try {
    if (String(u).startsWith('http')) {
      const p = new URL(u);
      if (p.host) headers.Referer = `${p.protocol}//${p.host}/`;
    }
  } catch { /* keep default */ }
  return headers;
}

async function play(reqIn) {
  const id = String(bodyOf(reqIn).id || '').trim();
  if (!id) return { parse: 0, url: '', message: '缺少播放 id' };
  const url = id.startsWith('http') ? id : HOST + id;
  const html = await getHtml(url);
  const idx = html.indexOf('player_aaaa');
  const seg = idx >= 0 ? html.slice(idx, idx + 4000) : '';
  let playUrl = '';
  let enc = '0';
  let m = seg.match(/player_aaaa\s*=\s*(\{.*?\})\s*<\/script>/s) || seg.match(/player_aaaa\s*=\s*(\{.*\})/s);
  if (m) {
    try {
      const cfg = JSON.parse(m[1]);
      playUrl = cfg.url || '';
      enc = String(cfg.encrypt ?? '0');
    } catch { playUrl = ''; }
  }
  if (!playUrl) {
    const m2 = seg.match(/"url"\s*:\s*"(.*?)"/);
    if (m2) playUrl = m2[1].replace(/\\\//g, '/');
  }
  try {
    if (enc === '1') playUrl = decodeURIComponent(playUrl);
    else if (enc === '2') playUrl = decodeURIComponent(Buffer.from(playUrl, 'base64').toString('utf8'));
  } catch { /* keep raw */ }
  if (playUrl && /\.(m3u8|mp4|flv|mkv|ts)(\?|$)/i.test(playUrl.split('#')[0])) {
    return { parse: 0, url: playUrl, header: playHeadersFor(playUrl) };
  }
  // py 原文此时返回 parse:1; 本规范要求提取失败显式返回空 url, 绝不伪造 parse:1
  return { parse: 0, url: '', message: '未提取到直链' };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const pg = pageOf(body.page ?? body.pg);
  const wd = String(body.wd || '').trim();
  if (!wd) return { page: pg, pagecount: pg, limit: 0, total: 0, list: [] };
  const url = `${HOST}/index.php/vod/search/page/${pg}/wd/${encodeURIComponent(wd)}.html`;
  const list = parseList(await getHtml(url));
  return { page: pg, pagecount: list.length ? pg + 1 : pg, limit: list.length, total: list.length, list };
}

export default function createSpider(name, config) {
  return {
    meta: { key: KEY, name: NAME, type: 3 },
    api: async (fastify) => {
      fastify.post('/init', init);
      fastify.post('/home', home);
      fastify.post('/homeVod', homeVod);
      fastify.post('/category', category);
      fastify.post('/detail', detail);
      fastify.post('/play', play);
      fastify.post('/search', search);
    },
    check: async () => true,
  };
}
