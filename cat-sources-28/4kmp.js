// 4KMP — Local JS spider（CatPaw）
// 来源：TVBox py ~/workspace/goals/tvbox-configs-for-ok/files/tvbox-upload/4kmp.py（297 行）
// 站点：https://4k-av.com（4kmp.com 会重定向过来），普通 HTML 抓取，无需登录、无加密。
// 列表：/movie/page-N.html（电影）、/tv/page-N.html（剧集）、
//       /tag/<标签>/page-N.html（分类）、/<年份>/page-N.html（年份）
//       注意：裸地址（/movie/、/2024/、首页 /）显示的是末页，必须拼 page-N.html
// 搜索：/s?u=关键词
// 详情：/{movie|tv}/{6位数字ID}-{英文slug}/，如 /movie/009353-kung-fu-hustle/
// 播放：详情页内嵌 <video><source src="...m3u8"> 直链，每片一个，
//       token 每片不同，必须到详情页现取；剧集分集在详情页 #rtlist，
//       电影相关片在侧栏 #recommlist；不含站内 /av/ 成人区
import axios from 'axios';
import { load } from 'cheerio';

const KEY = '4kmp';
const NAME = '4KMP';
const HOST = 'https://4k-av.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const TAGS = ['动作', '喜剧', '剧情', '爱情', '科幻', '动画', '惊悚', '犯罪',
  '悬疑', '奇幻', '战争', '冒险', '历史', '纪录片', '音乐', '家庭',
  '西部', '国产', '韩国'];
const YEARS = ['2026', '2025', '2024', '2023', '2022', '2021', '2020',
  '2019', '2018', '2017', '2016', '2015'];

const HEADERS = {
  'User-Agent': UA,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  Referer: HOST + '/',
};

function bodyOf(req) {
  return req?.body || {};
}

function pageOf(value) {
  const page = Number.parseInt(value, 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

function extendOf(req) {
  const body = bodyOf(req);
  return body.filters || body.extend || body.ext || body.filter || {};
}

function clean(s) {
  let out = String(s || '').replace(/<[^>]*>/g, ' ');
  out = out.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  out = out.replace(/&#(\d+);/g, (_, n) => {
    try {
      return String.fromCharCode(parseInt(n, 10));
    } catch {
      return '';
    }
  });
  return out.replace(/\s+/g, ' ').trim();
}

function first(pat, s, flags) {
  const m = new RegExp(pat, flags || '').exec(s || '');
  return m ? m[1] : '';
}

function fix(u) {
  if (!u) return '';
  const raw = String(u).trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return 'https:' + raw;
  if (raw.startsWith('/')) return HOST + raw;
  return HOST + '/' + raw;
}

async function getHtml(url) {
  try {
    const res = await axios.get(url, { headers: HEADERS, timeout: 15000 });
    if (res.status !== 200) return null;
    return typeof res.data === 'string' ? res.data : String(res.data || '');
  } catch {
    return null;
  }
}

// 列表页：每个条目是 <div class="NTMitem">（每 3 个包在一个 virow 里）
function parseList(html) {
  const out = [];
  if (!html) return out;
  const $ = load(html);
  const seen = new Set();
  $('.NTMitem').each((_, el) => {
    const $el = $(el);
    let href = $el.find('.title a').first().attr('href') || '';
    if (!href) {
      href = $el.find('a[href^="/movie/"], a[href^="/tv/"]').first().attr('href') || '';
    }
    if (!href || seen.has(href)) return;
    seen.add(href);
    let title = clean($el.find('h2').first().text());
    if (!title) title = clean($el.find('a[title]').first().attr('title') || '');
    if (!title) return;
    const res = clean($el.find('label[title="分辨率"]').first().text());
    const year = clean($el.find('label[title="年份"]').first().text());
    let dur = '';
    const shotText = $el.find('.screenshot').first().text();
    const durMatch = /([0-9:]+)/.exec(shotText || '');
    if (durMatch) dur = durMatch[1];
    let poster = $el.find('img[src*="poster_nail.jpg"]').first().attr('src') || '';
    if (!poster) poster = $el.find('img[src*="screenshot.jpg"]').first().attr('src') || '';
    const remarks = [res, dur, year].filter(Boolean).join(' · ');
    out.push({
      vod_id: href,
      vod_name: title,
      vod_pic: fix(poster),
      vod_remarks: remarks,
      vod_year: year,
    });
  });
  return out;
}

// 剧集分集：#rtlist 里的链接；电影相关片：侧栏 #recommlist。返回 [[名字, href]]
function parseEpisodes(html) {
  const eps = [];
  if (!html) return eps;
  const $ = load(html);
  const seen = new Set();
  $('#MainContent_reletv ul#rtlist a[href], ul#recommlist a[href]').each((_, a) => {
    const $a = $(a);
    const href = $a.attr('href') || '';
    if (!/^\/(movie|tv)\//.test(href) || seen.has(href)) return;
    seen.add(href);
    // 名字优先取链接内的 <h2>（电影相关片），没有 h2 再取 title 属性
    // （剧集分集如“猎罪图鉴 第1季第1集”），最后才取 span（剧集的 S01E01 编号）。
    // 注意：相关片链接里的 span 是分辨率标签（如 4K），不能当片名。
    let name = clean($a.find('h2').first().text());
    if (!name) name = clean($a.attr('title') || '');
    if (!name) name = clean($a.find('span').first().text());
    if (!name) name = `第${eps.length + 1}集`;
    eps.push([name, href]);
  });
  return eps;
}

function detailPath(vid) {
  let v = String(vid || '').trim();
  const m = /^https?:\/\/[^/]+(\/.*)$/.exec(v);
  if (m) v = m[1];
  return v;
}

async function init() {
  return {};
}

async function home() {
  const categories = [
    { type_id: 'movie', type_name: '电影' },
    { type_id: 'tv', type_name: '剧集' },
  ];
  const filters = {
    movie: [
      { key: 'tag', name: '分类', value: [{ n: '全部', v: '' }].concat(TAGS.map((t) => ({ n: t, v: t }))) },
      { key: 'year', name: '年份', value: [{ n: '全部', v: '' }].concat(YEARS.map((y) => ({ n: y + '年', v: y }))) },
    ],
    tv: [
      { key: 'year', name: '年份', value: [{ n: '全部', v: '' }].concat(YEARS.map((y) => ({ n: y + '年', v: y }))) },
    ],
  };
  const items = parseList(await getHtml(HOST + '/movie/page-1.html'));
  return { class: categories, list: items, filters };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const extend = extendOf(reqIn);
  const tid = String(body.id || body.tid || 'movie');
  const tag = String(extend.tag || '');
  const year = String(extend.year || '');
  const page = pageOf(body.page);
  let url;
  if (tid === 'movie' && tag) {
    url = HOST + '/tag/' + encodeURIComponent(tag) + '/page-' + page + '.html';
  } else if (year) {
    url = HOST + '/' + year + '/page-' + page + '.html';
  } else if (tid === 'tv') {
    url = HOST + '/tv/page-' + page + '.html';
  } else {
    url = HOST + '/movie/page-' + page + '.html';
  }
  const items = parseList(await getHtml(url));
  const pagecount = items.length ? page + 1 : page;
  return { page, pagecount, limit: items.length, total: items.length, list: items };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const page = pageOf(body.page);
  const key = String(body.wd || '').trim();
  if (!key) return { page, pagecount: page, limit: 0, total: 0, list: [] };
  const q = encodeURIComponent(key).replace(/%20/g, '+');
  const items = parseList(await getHtml(HOST + '/s?u=' + q));
  return { page, pagecount: page, limit: items.length, total: items.length, list: items };
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const list = [];
  for (const rawId of ids.filter(Boolean)) {
    const path = detailPath(rawId);
    if (!path.startsWith('/movie/') && !path.startsWith('/tv/')) continue;
    const html = await getHtml(HOST + path);
    if (!html) continue;
    const title = clean(first('<h1[^>]*>([\\s\\S]*?)</h1>', html));
    if (!title) continue;
    const res = clean(first('<span>分辨率:\\s*([^<]*)</span>', html));
    const dur = clean(first('<span>片长:\\s*([^<]*)</span>', html));
    const year = clean(first('年份:\\s*<a[^>]*>([^<]*)</a>', html));
    const tagbox = first('<div id="MainContent_tags"[^>]*>([\\s\\S]*?)</div>', html);
    const tags = tagbox
      ? [...tagbox.matchAll(/<a[^>]*>([^<]+)<\/a>/g)].map((m) => clean(m[1])).filter(Boolean)
      : [];
    let desc = [...html.matchAll(/<p class="cnline">([\s\S]*?)<\/p>/g)]
      .map((m) => clean(m[1])).join(' ');
    desc = clean(desc) || title;
    let poster = first('<img[^>]*src="([^"]+poster_nail\\.jpg)"', html);
    if (!poster) poster = HOST + path + 'poster_nail.jpg';
    const vod = {
      vod_id: path,
      vod_name: title,
      vod_pic: fix(poster),
      vod_year: year,
      vod_remarks: [res, dur].filter(Boolean).join(' · '),
      vod_content: desc,
    };
    if (tags.length) vod.vod_type = tags.join('/');
    const isTv = path.startsWith('/tv/');
    const eps = parseEpisodes(html);
    const linesFrom = [];
    const linesUrl = [];
    if (isTv && eps.length) {
      linesFrom.push('选集');
      linesUrl.push(eps.map(([n, h]) => `${n}$${h}`).join('#'));
    } else {
      linesFrom.push('正片');
      linesUrl.push('正片$' + path);
      if (eps.length) {
        // 电影：相关片放第二条线路，每条都是它自己的详情页
        linesFrom.push('相关推荐');
        linesUrl.push(eps.map(([n, h]) => `${n}$${h}`).join('#'));
      }
    }
    vod.vod_play_from = linesFrom.join('$$$');
    vod.vod_play_url = linesUrl.join('$$$');
    list.push(vod);
  }
  return { list };
}

async function play(reqIn) {
  const path = detailPath(bodyOf(reqIn).id);
  const fail = { parse: 0, url: '', message: '未提取到直链' };
  if (!path.startsWith('/movie/') && !path.startsWith('/tv/')) return fail;
  const url = HOST + path;
  const html = await getHtml(url);
  if (!html) return fail;
  let m3u8 = first('<source[^>]*src="([^"]+\\.m3u8[^"]*)"', html);
  if (!m3u8) m3u8 = first('(https?://[^"\'\\s]+\\.m3u8[^"\'\\s]*)', html);
  if (!m3u8) return fail;
  return {
    parse: 0,
    url: m3u8,
    header: { 'User-Agent': UA, Referer: url },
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
