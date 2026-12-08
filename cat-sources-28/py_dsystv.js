import axios from 'axios';
import { load } from 'cheerio';

const KEY = 'py_dsystv';
const NAME = '袋鼠影视';
const HOST = 'https://dsystv.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CATEGORIES = [
  { type_id: '1', type_name: '电影' },
  { type_id: '2', type_name: '电视剧' },
  { type_id: '3', type_name: '综艺' },
  { type_id: '4', type_name: '动漫' },
  { type_id: '44', type_name: '短剧' },
];

// py subs：只有电影和电视剧有子类型筛选
const SUBS = {
  '1': [['全部', '1'], ['动作片', '5'], ['喜剧片', '10'], ['科幻片', '7'], ['恐怖片', '8'], ['战争片', '9'], ['动画片', '41'], ['剧情片', '12'], ['爱情片', '6'], ['纪录片', '11']],
  '2': [['全部', '2'], ['国产剧', '13'], ['港台剧', '14'], ['欧美剧', '15'], ['日韩剧', '16'], ['海外剧', '42']],
};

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

async function getText(pathOrUrl) {
  const url = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : HOST + pathOrUrl;
  try {
    const r = await axios.get(url, {
      headers: { 'User-Agent': UA, Referer: HOST + '/', 'Accept-Language': 'zh-CN,zh;q=0.9' },
      timeout: 15000,
    });
    if (r.status >= 400) return null;
    return typeof r.data === 'string' ? r.data : String(r.data || '');
  } catch {
    return null;
  }
}

function parseList(html) {
  if (!html) return [];
  const $ = load(html);
  const out = [];
  const seen = new Set();
  $('a[href*="/movie/index"]').each((_, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    const m = href.match(/\/movie\/index(\d+)\.html/);
    if (!m || seen.has(m[1])) return;
    // py 只收 videopic / div.item 内带图 / 带图的 a；无图纯文字链接跳过
    const isVideopic = (a.attr('class') || '').includes('videopic');
    const img = a.find('img').first();
    const inItem = a.closest('div[class*="item"]').length > 0;
    if (!isVideopic && !inItem && !img.length) return;
    const name = (a.attr('title') || img.attr('alt') || '').trim();
    if (!name) return;
    seen.add(m[1]);
    let pic = '';
    if (img.length) {
      for (const at of ['data-original', 'data-src', 'data-echo', 'data-lazy', 'src']) {
        const cand = img.attr(at) || '';
        if (cand && !cand.includes('load.gif') && !cand.includes('loading')) { pic = cand; break; }
      }
    }
    const note = a.find('span').map((_, s) => $(s).text().trim()).get().filter(Boolean).join(' ');
    out.push({ vod_id: m[1], vod_name: name, vod_pic: fix(pic), vod_remarks: note.slice(0, 40) });
  });
  return out;
}

function parseRss(xmlText) {
  if (!xmlText) return [];
  const $ = load(xmlText, { xmlMode: true });
  const out = [];
  const seen = new Set();
  $('item').each((_, el) => {
    const item = $(el);
    const link = item.find('link').first().text().trim();
    const m = link.match(/\/movie\/index(\d+)\.html/);
    if (!m || seen.has(m[1])) return;
    const name = item.find('title').first().text().trim();
    if (!name) return;
    seen.add(m[1]);
    const thumb = item.find('thumbnail').attr('url') || '';
    const note = item.find('description').first().text().trim();
    out.push({ vod_id: m[1], vod_name: name, vod_pic: fix(thumb.trim()), vod_remarks: note.slice(0, 40) });
  });
  return out;
}

async function hotSearch() {
  try {
    const text = await getText('/api/app/data/hot-search.json?v=30');
    if (!text) return [];
    const data = JSON.parse(text);
    const items = (data && data.data && data.data.items) || (data && data.items) || [];
    const out = [];
    for (const x of items) {
      const name = String(x.name || '').trim();
      const vid = String(x.id || '').trim();
      if (!name || !vid) continue;
      out.push({ vod_id: vid, vod_name: name, vod_pic: '', vod_remarks: x.douban ? `豆瓣${x.douban}` : '' });
    }
    return out;
  } catch {
    return [];
  }
}

function parsePlaylist($, vid) {
  const groups = {};
  $('a[href*="/play/"]').each((_, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    const m = href.match(new RegExp(`/play/${vid}-(\\d+)-(\\d+)\\.html`));
    if (!m) return;
    const s = Number(m[1]);
    const e = Number(m[2]);
    const nm = (a.attr('title') || a.text()).trim();
    if (!groups[s]) groups[s] = {};
    if (!groups[s][e]) groups[s][e] = [];
    if (nm) groups[s][e].push(nm);
  });
  const froms = [];
  const urls = [];
  const epRe = /第.*[集期话]|^\d+$|HD|BD|TS|正片|预告|番外|国语|粤语|中字/;
  for (const s of Object.keys(groups).map(Number).sort((a, b) => a - b)) {
    const tab = $(`a[href="#playlist${s + 1}"]`).first();
    let name = '';
    if (tab.length) {
      name = ((tab.attr('title') || tab.text().trim().split(' ')[0]) || '').trim();
    }
    name = name || `线路${s + 1}`;
    const eps = [];
    for (const e of Object.keys(groups[s]).map(Number).sort((a, b) => a - b)) {
      const cand = groups[s][e].filter((x) => epRe.test(x));
      const nm = (cand[0] || `第${e + 1}集`).replace(/\$/g, '').replace(/#/g, '');
      eps.push(`${nm}$/play/${vid}-${s}-${e}.html`);
    }
    froms.push(name);
    urls.push(eps.join('#'));
  }
  return { froms, urls };
}

function metaProp($, prop) {
  return ($(`meta[property="${prop}"]`).attr('content') || $(`meta[name="${prop}"]`).attr('content') || '').trim();
}

function fieldOf(text, key) {
  const m = text.match(new RegExp(`${key}\\s*[:：]\\s*([^\\n]{1,120})`));
  return m ? m[1].trim().replace(/^[ \u3000|/]+|[ \u3000|/]+$/g, '') : '';
}

async function init() { return {}; }

async function home() {
  const filters = {};
  for (const c of CATEGORIES) {
    if (SUBS[c.type_id]) {
      filters[c.type_id] = [{ key: 'tid', name: '类型', value: SUBS[c.type_id].map(([n, v]) => ({ n, v })) }];
    }
  }
  const list = parseList(await getText('/index.html'));
  return { class: CATEGORIES, filters, list };
}

async function category(req) {
  const body = bodyOf(req);
  const pg = pageOf(body.page);
  const ex = extendOf(req);
  const real = String(ex.tid || body.id || '1');
  // py：只有第 1 页有内容
  if (pg !== 1) return { page: pg, pagecount: 1, limit: 24, total: 0, list: [] };
  let list = parseList(await getText(`/frim/index${real}.html`));
  if (!list.length) {
    list = parseRss(await getText('/xml/rss.xml'));
    if (list.length) return { page: 1, pagecount: 1, limit: 24, total: list.length, list };
  }
  return { page: 1, pagecount: 1, limit: 24, total: list.length, list };
}

async function detail(req) {
  const ids = Array.isArray(bodyOf(req).id) ? bodyOf(req).id : [bodyOf(req).id];
  const list = [];
  for (const rawId of ids.filter(Boolean)) {
    const vid = String(rawId).replace(/\D/g, '');
    if (!vid) continue;
    const html = await getText(`/movie/index${vid}.html`);
    if (!html) continue;
    const $ = load(html);
    const text = $('body').text().split('\n').map((x) => x.trim()).filter(Boolean).join('\n').replace(/[ \t\u3000]+/g, ' ');
    const { froms, urls } = parsePlaylist($, vid);
    const h1 = $('h1').first().text().trim();
    const ogTitle = metaProp($, 'og:title');
    const name = (ogTitle || h1).split('《').pop().split('》')[0].trim() || h1;
    list.push({
      vod_id: vid,
      vod_name: name,
      vod_pic: fix(metaProp($, 'og:image')),
      vod_year: fieldOf(text, '年份'),
      vod_area: fieldOf(text, '地区'),
      type_name: fieldOf(text, '类型'),
      vod_lang: fieldOf(text, '语言'),
      vod_actor: fieldOf(text, '主演'),
      vod_director: fieldOf(text, '导演'),
      vod_remarks: fieldOf(text, '豆瓣'),
      vod_content: metaProp($, 'og:description') || metaProp($, 'description'),
      vod_play_from: froms.join('$$$'),
      vod_play_url: urls.join('$$$'),
    });
  }
  return { list };
}

function refererOf(url) {
  const m = String(url).match(/(https?:\/\/[^/]+)\//);
  return m ? m[1] + '/' : HOST + '/';
}

async function play(req) {
  const id = String(bodyOf(req).id || '').trim();
  const pid = fix(id);
  if (/\.(m3u8|mp4)([?#]|$)/i.test(pid)) {
    return { parse: 0, url: pid, header: { 'User-Agent': UA, Referer: refererOf(pid) } };
  }
  const html = (await getText(pid)) || '';
  const flat = html.replace(/\\\//g, '/');
  let url = '';
  const patterns = [
    /var\s+now\s*=\s*["']([^"']+)["']/,
    /var\s+player_\w+\s*=\s*(\{.*?\})\s*[;<]/s,
    /"url"\s*:\s*"([^"]+\.(?:m3u8|mp4)[^"]*)"/,
    /url:\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["']/,
    /(https?:\/\/[^\s"'\\]+\.(?:m3u8|mp4)[^\s"'\\]*)/,
  ];
  for (const p of patterns) {
    const m = flat.match(p);
    if (!m) continue;
    let val = m[1];
    if (val.startsWith('{')) {
      try {
        val = JSON.parse(val).url || '';
      } catch {
        const m2 = val.match(/"(https?:\/\/[^"]+\.(?:m3u8|mp4)[^"]*)"/);
        val = m2 ? m2[1] : '';
      }
    }
    if (val && !val.startsWith('#')) { url = fix(val.split('$')[0]); break; }
  }
  if (!url) return { parse: 0, url: '', message: '未提取到直链' };
  return { parse: 0, url, header: { 'User-Agent': UA, Referer: refererOf(url) } };
}

async function search(req) {
  const body = bodyOf(req);
  const pg = pageOf(body.page);
  const wd = String(body.wd || '').trim();
  if (!wd || pg !== 1) return { page: pg, pagecount: pg, limit: 24, total: 0, list: [] };
  let list = parseList(await getText(`/search.php?searchword=${encodeURIComponent(wd)}&page=1`));
  if (!list.length) {
    const rss = parseRss(await getText('/xml/rss.xml'));
    list = rss.filter((x) => x.vod_name.includes(wd));
  }
  if (!list.length) {
    const hot = await hotSearch();
    list = hot.filter((x) => x.vod_name.includes(wd));
  }
  return { page: 1, pagecount: list.length ? 2 : 1, limit: list.length, total: list.length, list };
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
