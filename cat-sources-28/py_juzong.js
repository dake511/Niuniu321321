// 剧踪 — Local JS spider（CatPaw）
// 来源：TVBox py https://clun.top/py/juzong.py（337 行，现拉）
// 数据源：https://www.juzong01.me（MacCMS 站），普通抓取，无加密。
// 播放页 var player_data 里的 url 可能是明文 / url 解码 / base64 解码（encrypt 0/1/2），
// 解出 m3u8/mp4 直链才返回 parse:0；解不出直链时返回空 url + message，绝不伪造 parse:1。
// 注意：本站目前有阿里云 WAF（acw_sc__v2）拦截非浏览器请求，curl 直接返回 403；
// 下面的 _ensure_cookie 只做 py 同款的首页预热，不能过 JS 挑战，实测以测试结果为准。
import axios from 'axios';
import { load } from 'cheerio';

const KEY = 'py_juzong';
const NAME = '剧踪';
const HOST = 'https://www.juzong01.me';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9',
  Referer: HOST + '/',
};

const CATS = [
  ['1', '电影'], ['2', '剧集'], ['3', '综艺'], ['4', '动漫'],
  ['6', '动作片'], ['7', '喜剧片'], ['8', '爱情片'], ['9', '科幻片'],
  ['10', '恐怖片'], ['11', '剧情片'], ['12', '战争片'], ['13', '国产剧'],
  ['14', '港台剧'], ['15', '日韩剧'], ['16', '欧美剧'], ['20', '海外剧'],
  ['22', '犯罪片'], ['23', '动画片'],
];
const CATEGORIES = CATS.map(([type_id, type_name]) => ({ type_id, type_name }));

// 简易 cookie  jar：py 用 requests.Session 保持 cookie，这里手动透传 set-cookie。
let cookieHeader = '';
let cookieWarmed = false;

function storeCookies(res) {
  const set = res?.headers?.['set-cookie'];
  if (!set || !set.length) return;
  const map = new Map();
  for (const p of cookieHeader.split(';').map((s) => s.trim()).filter(Boolean)) {
    const i = p.indexOf('=');
    if (i > 0) map.set(p.slice(0, i), p.slice(i + 1));
  }
  for (const c of set) {
    const p = String(c).split(';')[0].trim();
    const i = p.indexOf('=');
    if (i > 0) map.set(p.slice(0, i), p.slice(i + 1));
  }
  cookieHeader = [...map.entries()].map(([k, v]) => k + '=' + v).join('; ');
}

function bodyOf(req) { return req?.body || {}; }
function pageOf(v) { const p = Number.parseInt(v, 10); return Number.isFinite(p) && p > 0 ? p : 1; }
function fix(u) {
  if (!u) return '';
  const s = String(u).trim();
  if (!s) return '';
  if (s.startsWith('//')) return 'https:' + s;
  if (s.startsWith('/')) return HOST + s;
  return s;
}

async function ensureCookie() {
  if (cookieWarmed) return;
  cookieWarmed = true;
  try {
    const res = await axios.get(HOST + '/', { headers: HEADERS, timeout: 15000, validateStatus: () => true });
    storeCookies(res);
  } catch { /* ignore */ }
}

async function getText(url, timeout = 15000) {
  await ensureCookie();
  try {
    const headers = { ...HEADERS };
    if (cookieHeader) headers.Cookie = cookieHeader;
    const res = await axios.get(url, { headers, timeout, validateStatus: () => true });
    storeCookies(res);
    if (res.status !== 200) return '';
    return typeof res.data === 'string' ? res.data : String(res.data || '');
  } catch {
    return '';
  }
}

function parseList(html) {
  if (!html) return [];
  const $ = load(html);
  const items = [];
  const seen = new Set();
  $('a.stui-vodlist__thumb[href*="/voddetail/"]').each((_, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    const m = href.match(/\/voddetail\/(\d+)/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    let pic = fix(a.attr('data-original') || a.attr('data-src') || '');
    const img = a.find('img').first();
    if (!pic && img.length) pic = fix(img.attr('data-original') || img.attr('src') || '');
    if (!pic) {
      const style = a.attr('style') || '';
      const bm = style.match(/url\(["']?([^"')\s]+)/);
      if (bm) pic = fix(bm[1]);
    }
    let title = (a.attr('title') || '').trim();
    if (!title && img.length) title = (img.attr('alt') || '').trim();
    if (!title) title = a.text().trim();
    if (!title) return;
    let remark = a.find('span.pic-text').first().text().trim();
    if (!remark) {
      const parent = a.parent();
      if (parent.length) remark = parent.find('p.text').first().text().trim().slice(0, 30);
    }
    items.push({ vod_id: m[1], vod_name: title, vod_pic: pic, vod_remarks: remark });
  });
  return items;
}

async function init() {
  await ensureCookie();
  return {};
}

async function home() {
  const html = await getText(HOST + '/');
  const recs = parseList(html).slice(0, 30);
  return { class: CATEGORIES, list: recs, filters: {} };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const tid = String(body.id || body.tid || '1');
  const pg = pageOf(body.page);
  // 与 py 一致：第 1 页走 /vodtype/{tid}/，第 2 页起走 /vodshow/{tid}-----------{pg}---.html
  const url = pg === 1
    ? `${HOST}/vodtype/${tid}/`
    : `${HOST}/vodshow/${tid}-----------${pg}---.html`;
  const html = await getText(url);
  const list = parseList(html);
  let pagecount = pg;
  if (html) {
    const $ = load(html);
    const nums = [];
    $('ul.pagination a').each((_, el) => {
      const href = $(el).attr('href') || '';
      const pm = href.match(/\/vodshow\/\d+-----------(\d+)/);
      if (pm) nums.push(parseInt(pm[1], 10));
    });
    if (nums.length) pagecount = Math.max(...nums);
  }
  return {
    list,
    page: pg,
    pagecount: Math.max(pagecount, pg),
    limit: list.length,
    total: pagecount > 1 ? pagecount * 36 : list.length,
  };
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const result = { list: [] };
  const vid = String((ids.filter(Boolean)[0] ?? '')).trim();
  if (!vid) return result;
  const html = await getText(`${HOST}/voddetail/${vid}/`);
  if (!html) return result;
  const $ = load(html);
  const name = $('h1').first().text().trim() || $('h2').first().text().trim();
  let pic = '';
  const imgNode = $('.stui-content__thumb img').first();
  if (imgNode.length) pic = fix(imgNode.attr('data-original') || imgNode.attr('src') || '');
  if (!pic) pic = fix($('meta[property="og:image"]').attr('content') || '');
  let desc = $('span.detail-content').first().text().trim();
  if (!desc) desc = ($('meta[name="description"]').attr('content') || '').trim();
  const dataText = $('p.data').map((_, el) => $(el).text()).get().join(' ');
  let year = '';
  const ym = dataText.match(/(\d{4})/);
  if (ym) year = ym[1];
  let area = '';
  const am = dataText.match(/地区[：:]\s*(\S+)/);
  if (am) area = am[1];
  const actors = [];
  const directors = [];
  $('p.data').each((_, el) => {
    const pt = $(el).text().trim();
    const names = $(el).find('a').map((__, a) => $(a).text().trim()).get().filter(Boolean);
    if (pt.startsWith('主演')) actors.push(...names);
    else if (pt.startsWith('导演')) directors.push(...names);
  });
  const sources = [];
  const episodes = [];
  // py 用 contains(@class,"stui-pannel") 是子串匹配：真实 class 是
  // "stui-pannel-box b playlist mb"（含 stui-pannel-box，不含 stui-pannel 这个 token），
  // 所以这里必须用 [class*="..."] 子串选择器，不能用 div.stui-pannel.playlist。
  $('div[class*="stui-pannel"][class*="playlist"]').each((_, panel) => {
    let srcTitle = $(panel).find('h3.title').first().text().replace(/\s+/g, ' ').trim();
    if (!srcTitle) srcTitle = '线路' + (sources.length + 1);
    const epList = [];
    $(panel).find('ul.stui-content__playlist a').each((__, a) => {
      const epName = $(a).text().trim();
      const epHref = $(a).attr('href') || '';
      if (!epName || !epHref) return;
      epList.push(epName + '$' + fix(epHref));
    });
    if (epList.length) {
      sources.push(srcTitle);
      episodes.push(epList.join('#'));
    }
  });
  if (!sources.length) return result;
  result.list.push({
    vod_id: vid,
    vod_name: name,
    vod_pic: pic,
    vod_year: year,
    vod_area: area,
    vod_actor: actors.join(' '),
    vod_director: directors.join(' '),
    vod_content: desc,
    vod_remarks: year,
    vod_play_from: sources.join('$$$'),
    vod_play_url: episodes.join('$$$'),
  });
  return result;
}

async function play(reqIn) {
  const body = bodyOf(reqIn);
  const url = String(body.id || '').trim();
  if (!url) return { parse: 0, url: '', message: '播放地址为空' };
  // 直链直接返回
  if (/\.(m3u8|mp4|flv|mkv|ts)(\?|$)/i.test(url)) {
    return { parse: 0, url, header: HEADERS };
  }
  // 本站播放页：提取 player_data 尝试解密
  if (url.includes(HOST) && url.includes('/vodplay/')) {
    const html = await getText(url);
    if (html) {
      const m = html.match(/var\s+player_data\s*=\s*(\{.*?\})\s*</s);
      if (m) {
        try {
          const pd = JSON.parse(m[1]);
          let playUrl = String(pd.url || '').trim();
          const encrypt = String(pd.encrypt ?? '0');
          if (encrypt === '1') playUrl = decodeURIComponent(playUrl);
          else if (encrypt === '2') playUrl = decodeURIComponent(Buffer.from(playUrl, 'base64').toString('utf-8'));
          if (playUrl && /\.(m3u8|mp4)(\?|$)/i.test(playUrl)) {
            return { parse: 0, url: playUrl, header: { 'User-Agent': UA, Referer: HOST + '/' } };
          }
        } catch { /* fall through */ }
      }
    }
    return { parse: 0, url: '', message: '未从播放页解出直链' };
  }
  return { parse: 0, url: '', message: '非本站播放页，未提取到直链' };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const page = pageOf(body.page);
  const wd = String(body.wd || '').trim();
  if (!wd) return { page, pagecount: page, limit: 0, total: 0, list: [] };
  // 与 py 一致：搜索只有第 1 页形态，/vodsearch/-------------/?wd=
  const html = await getText(`${HOST}/vodsearch/-------------/?wd=${encodeURIComponent(wd)}`);
  const list = parseList(html);
  return { list, page, pagecount: list.length ? page + 1 : page, limit: list.length, total: list.length };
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
