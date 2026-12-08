import axios from 'axios';
import { load } from 'cheerio';

const KEY = 'py_yangguang';
const NAME = '阳光影视';
const HOST = 'https://www.yangguangbd.com';
const UA = 'Mozilla/5.0';

const CATEGORIES = [
  { type_id: 'dying', type_name: '电影' },
  { type_id: 'dshiju', type_name: '电视剧' },
  { type_id: 'dman', type_name: '动漫' },
  { type_id: 'zying', type_name: '综艺' },
  { type_id: 'jilupian', type_name: '纪录片' },
  { type_id: 'duanju', type_name: '短剧' },
];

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

async function getText(url) {
  try {
    const r = await axios.get(url, {
      headers: { 'User-Agent': UA, Referer: HOST + '/' },
      timeout: 15000,
    });
    return typeof r.data === 'string' ? r.data : String(r.data || '');
  } catch {
    return '';
  }
}

function cards(html) {
  if (!html) return [];
  const $ = load(html);
  const out = [];
  const seen = new Set();
  $('a.stui-vodlist__thumb').each((_, el) => {
    const a = $(el);
    const m = (a.attr('href') || '').match(/\/ygn\/(\d+)\.html/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    const img = a.find('img').first();
    const pic = a.attr('data-original') || a.attr('data-src') || img.attr('data-original') || img.attr('src') || '';
    const title = (a.attr('title') || '').trim() || (img.attr('alt') || '').trim() || a.text().trim();
    out.push({ vod_id: m[1], vod_name: title, vod_pic: fix(pic) });
  });
  return out;
}

function metaOf($) {
  const txt = $('div[class*="stui-content__detail"] p').map((_, p) => $(p).text()).get().join('\n');
  const m = {};
  for (const [key, ck] of [['vod_actor', '主演'], ['vod_director', '导演'], ['vod_area', '地区'], ['vod_year', '年份'], ['vod_remarks', '状态'], ['vod_class', '类型']]) {
    const mm = txt.match(new RegExp(`${ck}\\s*[:：]\\s*([^\\n]+)`));
    if (mm) m[key] = mm[1].trim();
  }
  return m;
}

async function init() { return {}; }

async function home() {
  const html = await getText(HOST);
  return { class: CATEGORIES, list: cards(html), filters: {} };
}

async function category(req) {
  const body = bodyOf(req);
  const pg = pageOf(body.page);
  const tid = String(body.id || 'dying');
  // py：第 1 页 /ygx/{tid}-----------.html；其余页 /ygx/{tid}--------{pg}---.html
  const url = pg === 1
    ? `${HOST}/ygx/${tid}-----------.html`
    : `${HOST}/ygx/${tid}--------${pg}---.html`;
  const list = cards(await getText(url));
  return { page: pg, pagecount: 9999, limit: 36, total: 999999, list };
}

async function detail(req) {
  const ids = Array.isArray(bodyOf(req).id) ? bodyOf(req).id : [bodyOf(req).id];
  const list = [];
  for (const rawId of ids.filter(Boolean)) {
    const vid = String(rawId);
    const html = await getText(`${HOST}/ygn/${vid}.html`);
    if (!html) continue;
    const $ = load(html);
    const name = $('h1').first().text().trim();
    const pic = $('div[class*="stui-content__thumb"] img').attr('data-original')
      || $('div[class*="stui-content__thumb"] img').attr('src') || '';
    const sources = [];
    const urls = [];
    const seen = new Set();
    // 注：当前站点模板已变，详情页不再含 stui-content__playlist 播放列表，
    // 只有“立即播放”按钮（/ygb/{vid}-1-1.html）；播放列表在播放页上，
    // 结构与 py 原解析一致（stui-pannel-box + ul.stui-content__playlist）。
    // 先按 py 原样解析详情页，再取播放页补全。
    function collectPlaylist($scope) {
      $scope('div[class*="stui-pannel-box"]').has('ul[class*="stui-content__playlist"]').each((_, box) => {
        const b = $scope(box);
        const src = b.find('h2[class*="title"]').first().text().trim() || `线路${sources.length + 1}`;
        const eps = [];
        b.find('ul[class*="stui-content__playlist"] a').each((_, el) => {
          const a = $scope(el);
          const href = a.attr('href') || '';
          if (!href || seen.has(href)) return;
          seen.add(href);
          eps.push(`${a.text().trim()}${'$'}${fix(href)}`);
        });
        if (eps.length) {
          sources.push(src);
          urls.push(eps.join('#'));
        }
      });
    }
    collectPlaylist($);
    const playNow = $('a[href*="/ygb/"]').filter((_, a) => $(a).text().includes('立即播放')).attr('href')
      || $('a[href*="/ygb/"]').first().attr('href') || '';
    if (!sources.length && playNow) {
      const playHtml = await getText(fix(playNow));
      if (playHtml) collectPlaylist(load(playHtml));
    }
    if (!sources.length && playNow) {
      sources.push('默认');
      urls.push(`正片$${fix(playNow)}`);
    }
    const info = {
      vod_id: vid,
      vod_name: name,
      vod_pic: fix(pic),
      vod_play_from: sources.join('$$$'),
      vod_play_url: urls.join('$$$'),
    };
    Object.assign(info, metaOf($));
    list.push(info);
  }
  return { list };
}

async function play(req) {
  const id = String(bodyOf(req).id || '').trim();
  const html = await getText(fix(id));
  let playUrl = '';
  if (html) {
    const m = html.match(/player_\w+\s*=\s*(\{.*?\})\s*<\/script/s);
    if (m) {
      try {
        playUrl = JSON.parse(m[1].replace(/\\\//g, '/')).url || '';
      } catch {
        playUrl = '';
      }
    }
    if (!playUrl) {
      const mm = html.match(/(?:https?:)?\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/);
      if (mm) {
        playUrl = mm[0];
        if (playUrl.startsWith('//')) playUrl = 'https:' + playUrl;
      }
    }
  }
  const header = { 'User-Agent': UA };
  if (playUrl) {
    const hm = playUrl.match(/https?:\/\/([^/]+)/);
    header.Referer = hm ? `https://${hm[1]}/` : HOST;
  }
  if (!playUrl) return { parse: 0, url: '', message: '未提取到直链', header };
  return { parse: 0, url: playUrl, header };
}

async function search(req) {
  const body = bodyOf(req);
  const pg = pageOf(body.page);
  const wd = String(body.wd || '').trim();
  if (!wd) return { page: pg, pagecount: pg, limit: 36, total: 0, list: [] };
  // py：/ygs/{key}-------------.html（13 个短横线）
  const list = cards(await getText(`${HOST}/ygs/${encodeURIComponent(wd)}-------------.html`));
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
