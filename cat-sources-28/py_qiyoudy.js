// 奇优影视 — Local JS spider (CatPaw)
// py 源码: https://clun.top/py/qiyoudy.py (206 行)
// 注意: py 实际是普通 HTML 抓取, 并非 MacCMS provide/vod API:
//   站点 http://www.qiyoudy2.com, 分类 /list/{tid}.html 或 /list/{tid}_{pg}.html,
//   详情 /view/{id}.html, 搜索 /search.php?searchword=,
//   播放页取 videoUrl="..." 或 iframe 再取, iframe 内二次接口为
//   {iframe域名}/player/api.php?url=&sign=&t= (返回 {"code":200,"url":...})。
//   本文件严格照 py 写, 不编造 provide/vod 接口。
// 播放: 拿到直链才 parse:0, 提取失败返回空 url + message, 绝不伪造 parse:1。
import axios from 'axios';
import { load } from 'cheerio';

const KEY = 'py_qiyoudy';
const NAME = '奇优影视';
const HOST = 'http://www.qiyoudy2.com';
const UA = 'Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)';
const CATEGORIES = [
  { type_id: '1', type_name: '电影' },
  { type_id: '2', type_name: '电视剧' },
  { type_id: '3', type_name: '动漫' },
  { type_id: '4', type_name: '综艺' },
];

function bodyOf(req) { return req?.body || {}; }
function pageOf(v) { const p = Number.parseInt(v, 10); return Number.isFinite(p) && p > 0 ? p : 1; }
function extendOf(req) { const b = bodyOf(req); return b.filters || b.extend || b.ext || b.filter || {}; }

function fix(u) {
  if (!u) return '';
  const s = String(u).trim();
  if (!s) return '';
  if (s.startsWith('//')) return 'http:' + s;
  if (s.startsWith('/')) return HOST + s;
  return s;
}

function headers(referer) {
  return { 'User-Agent': UA, Referer: referer || HOST + '/' };
}

// 对应 py _get: 去 BOM, 去 xml 声明, 容错解码
async function getHtml(url, referer) {
  try {
    const res = await axios.get(url, {
      headers: headers(referer),
      timeout: 20000,
      responseType: 'arraybuffer',
    });
    let text = Buffer.from(res.data).toString('utf8');
    text = text.replace(/^\uFEFF/, '').replace(/^\s*<\?xml[^>]*\?>/, '');
    return text;
  } catch {
    return '';
  }
}

// 对应 py _parse_list: a[href*="/view/"] -> /view/(\d+).html
function parseList(html) {
  if (!html) return [];
  const $ = load(html);
  const result = [];
  const seen = new Set();
  $('a[href*="/view/"]').each((_, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    const m = href.match(/\/view\/(\d+)\.html/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    const title = (a.attr('title') || '').trim() || a.text().trim();
    let pic = a.attr('data-original') || '';
    if (!pic) {
      const img = a.find('img').first();
      pic = img.attr('data-original') || img.attr('data-src') || img.attr('src') || '';
    }
    pic = fix(pic);
    if (!pic.startsWith('http')) pic = '';
    result.push({ vod_id: m[1], vod_name: title, vod_pic: pic });
  });
  return result;
}

async function init() { return {}; }

async function home() {
  return { class: CATEGORIES, list: parseList(await getHtml(HOST + '/')), filters: {} };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const tid = String(body.id || body.tid || '1');
  const pg = pageOf(body.page ?? body.pg);
  void extendOf(reqIn); // py 不用筛选参数, 保留兼容入口
  const url = pg === 1 ? `${HOST}/list/${tid}.html` : `${HOST}/list/${tid}_${pg}.html`;
  // py 原样: pagecount 99, limit 36, total 999
  return { page: pg, pagecount: 99, limit: 36, total: 999, list: parseList(await getHtml(url)) };
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const list = [];
  for (const vid of ids.filter(Boolean)) {
    const html = await getHtml(`${HOST}/view/${vid}.html`);
    if (!html) continue;
    const $ = load(html);
    const name = $('h1').first().text().trim() || $('h2').first().text().trim();
    const picRaw = $('.stui-content__thumb img').first().attr('data-original')
      || $('.stui-content__thumb img').first().attr('src') || '';
    // 线路名: nav-tabs 里 #downN 对应的文本
    const tabMap = {};
    const sources = [];
    $('ul.nav-tabs li a[data-toggle="tab"]').each((_, el) => {
      const a = $(el);
      const href = a.attr('href') || '';
      const txt = a.text().trim();
      if (href.startsWith('#') && txt) {
        tabMap[href.slice(1)] = txt;
        sources.push(txt);
      }
    });
    const episodes = [];
    $('div.tab-pane[id^="down"]').each((_, pane) => {
      const eps = [];
      $(pane).find('a[href*="/play/"]').each((_, el) => {
        const a = $(el);
        const t = (a.attr('title') || '').trim() || a.text().trim();
        eps.push(`${t}$${fix(a.attr('href') || '')}`);
      });
      if (eps.length) episodes.push(eps.join('#'));
    });
    let froms = sources;
    let urls = episodes;
    if (!episodes.length) {
      const fr = $('.play-btn a').first().attr('href') || '';
      if (fr) {
        urls = [`正片$${fix(fr)}`];
        froms = ['线路1'];
      } else {
        urls = [];
        froms = [];
      }
    }
    if (!froms.length && urls.length) froms = urls.map((_, i) => `线路${i + 1}`);
    list.push({
      vod_id: String(vid),
      vod_name: name,
      vod_pic: fix(picRaw),
      vod_play_from: froms.join('$$$'),
      vod_play_url: urls.join('$$$'),
    });
  }
  return { list };
}

// 对应 py _parse_play
async function parsePlay(url) {
  const html = await getHtml(url);
  if (!html) return '';
  let d = html.match(/videoUrl\s*=\s*"([^"]+)"/);
  if (d) return d[1];
  const m = html.match(/<iframe[^>]*src="([^"]+)"/);
  if (!m) return '';
  let fsrc = m[1];
  if (fsrc.startsWith('//')) fsrc = 'http:' + fsrc;
  else if (fsrc.startsWith('/')) fsrc = HOST + fsrc;
  const fhtml = await getHtml(fsrc, HOST);
  if (!fhtml) return '';
  d = fhtml.match(/videoUrl\s*=\s*"([^"]+)"/);
  if (d) return d[1];
  // api.php 二次接口
  const urlM = fhtml.match(/const Url = "([^"]+)"/);
  const signM = fhtml.match(/const Sign = "([^"]+)"/);
  const fromM = fhtml.match(/const From = "([^"]+)"/);
  if (urlM && signM) {
    try {
      const originM = fsrc.match(/^(https?:\/\/[^/]+)/);
      const api = (originM ? originM[1] : HOST) + '/player/api.php';
      const res = await axios.get(api, {
        params: { url: urlM[1], sign: signM[1], t: fromM ? fromM[1] : 'm3u8' },
        headers: { 'User-Agent': UA, Referer: HOST + '/' },
        timeout: 20000,
      });
      const j = res.data || {};
      if (j.code === 200 && j.url) return j.url;
    } catch { /* fall through */ }
  }
  return '';
}

async function play(reqIn) {
  const id = String(bodyOf(reqIn).id || '').trim();
  if (!id) return { parse: 0, url: '', message: '缺少播放 id' };
  const url = await parsePlay(fix(id));
  if (!url) return { parse: 0, url: '', message: '未提取到直链' };
  const header = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  };
  const originM = url.match(/^https?:\/\/[^/]+/);
  if (originM) header.Referer = originM[0] + '/';
  return { parse: 0, url, header };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const pg = pageOf(body.page ?? body.pg);
  const wd = String(body.wd || '').trim();
  if (!wd) return { page: pg, pagecount: pg, limit: 0, total: 0, list: [] };
  const html = await getHtml(`${HOST}/search.php?searchword=${encodeURIComponent(wd)}`);
  const list = parseList(html);
  return { page: pg, pagecount: list.length ? pg + 1 : pg, limit: list.length, total: list.length, list };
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
