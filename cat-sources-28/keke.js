// 可可影视 — Local JS spider（CatPaw）
// 来源：TVBox py ~/workspace/goals/tvbox-configs-for-ok/files/tvbox-upload/keke.py（355 行）
// 数据源：https://www.kkys20.com，普通抓取，无加密。详情页先探测首集是否可播，
// 把可播线路排到前面；播放页提取 playSource.src / m3u8 / mp4 直链。
// 注意：py 里提取失败会返回 parse:1 交给播放器嗅探；按猫源规范，提取失败
// 一律返回 parse:0 + 空 url + message，绝不伪造 parse:1。
import axios from 'axios';
import { load } from 'cheerio';

const KEY = 'keke';
const NAME = '可可影视';
const HOST = 'https://www.kkys20.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, Referer: HOST + '/' };
const RDUL_URL = 'https://vf.esadj.com/vod_pc_static_kkdy/js/rdul.js?ver=123456666';

const CATEGORIES = [
  { type_id: '1', type_name: '电影' },
  { type_id: '2', type_name: '连续剧' },
  { type_id: '3', type_name: '动漫' },
  { type_id: '4', type_name: '综艺' },
  { type_id: '6', type_name: '短剧' },
];

// 筛选：与 py 的 _build_filters 一致（type / area / lang / year / sort）。
const FILTER_TYPES = {
  1: ['剧情', '喜剧', '动作', '爱情', '恐怖', '惊悚', '犯罪', '科幻', '悬疑', '奇幻', '冒险', '战争', '历史', '古装', '家庭', '传记', '武侠', '歌舞', '短片', '动画', '儿童', '职场'],
  2: ['剧情', '爱情', '喜剧', '犯罪', '悬疑', '古装', '动作', '家庭', '惊悚', '奇幻', '美剧', '科幻', '历史', '战争', '韩剧', '武侠', '言情', '恐怖', '冒险', '都市', '职场'],
  3: ['动态漫画', '剧情', '动画', '喜剧', '冒险', '动作', '奇幻', '科幻', '儿童', '搞笑', '爱情', '家庭', '短片', '热血', '益智', '悬疑', '经典', '校园', 'Anime', '运动', '亲子', '青春', '恋爱', '武侠', '惊悚'],
  4: ['纪录', '真人秀', '记录', '脱口秀', '剧情', '历史', '喜剧', '传记', '相声', '节目', '歌舞', '冒险', '运动', 'Season', '犯罪', '短片', '搞笑', '晚会'],
  6: ['王爷太子', '霸道总裁', '屌丝逆袭', '赘婿系列', '重生系列', '穿越短剧', '美女总裁', '娇妻系列', '龙王系列', '都市言情', '逆袭', '甜宠', '虐恋', '穿越', '重生', '剧情', '科幻', '武侠', '爱情', '动作', '战争', '冒险', '其它'],
};
const FILTER_AREAS = {
  1: [['大陆', '中国大陆'], ['香港', '中国香港'], ['台湾', '中国台湾'], ['美国', '美国'], ['日本', '日本'], ['韩国', '韩国'], ['英国', '英国'], ['法国', '法国'], ['德国', '德国'], ['印度', '印度'], ['泰国', '泰国'], ['丹麦', '丹麦'], ['瑞典', '瑞典'], ['巴西', '巴西'], ['加拿大', '加拿大'], ['俄罗斯', '俄罗斯'], ['意大利', '意大利'], ['比利时', '比利时'], ['爱尔兰', '爱尔兰'], ['西班牙', '西班牙'], ['澳大利亚', '澳大利亚'], ['其他', '其他']],
  2: [['大陆', '中国大陆'], ['香港', '中国香港'], ['韩国', '韩国'], ['美国', '美国'], ['日本', '日本'], ['法国', '法国'], ['英国', '英国'], ['德国', '德国'], ['台湾', '中国台湾'], ['泰国', '泰国'], ['印度', '印度'], ['其他', '其他']],
  3: [['日本', '日本'], ['大陆', '中国大陆'], ['台湾', '中国台湾'], ['美国', '美国'], ['香港', '中国香港'], ['韩国', '韩国'], ['英国', '英国'], ['法国', '法国'], ['德国', '德国'], ['印度', '印度'], ['泰国', '泰国'], ['丹麦', '丹麦'], ['瑞典', '瑞典'], ['巴西', '巴西'], ['加拿大', '加拿大'], ['俄罗斯', '俄罗斯'], ['意大利', '意大利'], ['比利时', '比利时'], ['爱尔兰', '爱尔兰'], ['西班牙', '西班牙'], ['澳大利亚', '澳大利亚'], ['其他', '其他']],
  4: [['大陆', '中国大陆'], ['香港', '中国香港'], ['台湾', '中国台湾'], ['美国', '美国'], ['日本', '日本'], ['韩国', '韩国'], ['其他', '其他']],
};
const FILTER_LANGS = ['国语', '粤语', '英语', '日语', '韩语', '法语', '其他'];
const FILTER_YEARS = [['2026', '2026'], ['2025', '2025'], ['2024', '2024'], ['2023', '2023'], ['2022', '2022'], ['2021', '2021'], ['2020', '2020'], ['10年代', '2010_2019'], ['00年代', '2000_2009'], ['90年代', '1990_1999'], ['80年代', '1980_1989'], ['更早', '0_1979']];
const FILTER_SORTS = {
  1: [['综合', '1'], ['最新', '2'], ['最热', '3'], ['评分', '4']],
  2: [['综合', '1'], ['最新', '2'], ['最热', '3'], ['评分', '4']],
  3: [['综合', '1'], ['最新', '2'], ['最热', '3'], ['评分', '4']],
  4: [['综合', '1'], ['最新', '2'], ['最热', '3'], ['评分', '4']],
  6: [['综合', '1'], ['最新', '2'], ['最热', '3']],
};

function buildFilters() {
  const result = {};
  for (const c of CATEGORIES) {
    const tid = c.type_id;
    const items = [{ key: 'type', name: '类型', value: [{ n: '全部', v: '' }].concat((FILTER_TYPES[tid] || []).map((t) => ({ n: t, v: t }))) }];
    if (tid !== '6') {
      items.push(
        { key: 'area', name: '地区', value: [{ n: '全部', v: '' }].concat((FILTER_AREAS[tid] || []).map(([n, v]) => ({ n, v }))) },
        { key: 'lang', name: '语言', value: [{ n: '全部', v: '' }].concat(FILTER_LANGS.map((l) => ({ n: l, v: l }))) },
        { key: 'year', name: '年份', value: [{ n: '全部', v: '' }].concat(FILTER_YEARS.map(([n, v]) => ({ n, v }))) },
      );
    }
    items.push({ key: 'sort', name: '排序', value: (FILTER_SORTS[tid] || FILTER_SORTS[1]).map(([n, v]) => ({ n, v })) });
    result[tid] = items;
  }
  return result;
}

// 图片 host：静态列表 + init 时从 rdul.js 动态补（与 py 一致）。
let imageHosts = ['https://vres.esadj.com', 'https://103.39.111.180:51050', 'https://103.39.111.184:51050', 'https://vres.enbymae.com', 'https://vres.cyscyy.com'];
let imageHost = imageHosts[0];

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

function imgUrl(u) {
  try {
    const url = new URL(u);
    return imageHost.replace(/\/+$/, '') + (url.pathname || '');
  } catch {
    return u;
  }
}

function pic(u) {
  if (!u) return '';
  let s = String(u).trim();
  if (!s || s.toLowerCase().includes('logo_placeholder')) return '';
  if (s.startsWith('//')) s = 'https:' + s;
  if (s.startsWith('http')) {
    try {
      const host = (new URL(s).hostname || '').toLowerCase();
      if (host.includes('vres.') || s.includes(':51050')) return imgUrl(s);
    } catch { /* ignore */ }
    return s;
  }
  if (s.startsWith('/')) return imgUrl(imageHost + s);
  return imgUrl(imageHost + '/' + s.replace(/^\/+/, ''));
}

async function getText(url, timeout = 15000) {
  try {
    const res = await axios.get(url, { headers: HEADERS, timeout, validateStatus: () => true });
    if (res.status !== 200) return '';
    return typeof res.data === 'string' ? res.data : String(res.data || '');
  } catch {
    return '';
  }
}

function parseList(html) {
  if (!html) return [];
  const $ = load(html);
  const out = [];
  const seen = new Set();
  $('.module-item a.v-item').each((_, el) => {
    const a = $(el);
    const href = a.attr('href') || '';
    const m = href.match(/\/detail\/(\d+)\.html/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    const name = a.find('.v-item-title:not([style])').first().text().trim();
    if (!name) return;
    const picAttr = a.find('img:not([data-original*="logo_placeholder"])').first().attr('data-original') || '';
    const rem = a.find('.v-item-bottom').first().text().trim();
    out.push({ vod_id: m[1], vod_name: name, vod_pic: pic(picAttr), vod_remarks: rem });
  });
  return out;
}

// 播放页是否内嵌可直接播放的 m3u8/mp4（否则为 APP 专属线路）。
// 光有 URL 不够——部分 CDN 会 403，需带播放器同款 headers 实测出流。
async function playable(playPageUrl) {
  const html = await getText(playPageUrl, 15000);
  if (!html) return false;
  let m = html.match(/playSource\s*=\s*\{[^}]*?src:\s*"([^"]+)"/)
    || html.match(/https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4|flv|mkv|webm)[^\s"'<>]*/);
  if (!m) return false;
  const u = fix(m[1]);
  try {
    const res = await axios.get(u, {
      headers: { 'User-Agent': UA, Referer: HOST + '/' },
      timeout: 8000, responseType: 'arraybuffer', validateStatus: () => true,
    });
    if (res.status !== 200 || !res.data) return false;
    const head = Buffer.from(res.data).toString('utf-8', 0, 16).trimStart().toLowerCase();
    return !!head && !head.startsWith('<');
  } catch {
    return false;
  }
}

function playLines($) {
  const sources = [];
  $('div.source-list-box-main a.source-item').each((_, el) => {
    const name = $(el).find('span.source-item-label').first().text().trim();
    if (name) sources.push(name);
  });
  const lines = [];
  $('div.episode-list-box-main > div.episode-list').each((_, el) => {
    const eps = [];
    $(el).find('a[href*="/play/"]').each((__, a) => {
      const name = $(a).text().trim() || '播放';
      const href = $(a).attr('href') || '';
      if (href) eps.push(name + '$' + fix(href));
    });
    if (eps.length) lines.push(eps);
  });
  if (!lines.length) return [];
  const names = sources.length ? sources.slice() : lines.map((_, i) => '线路' + (i + 1));
  while (names.length < lines.length) names.push('线路' + (names.length + 1));
  const pairs = [];
  for (let i = 0; i < lines.length; i++) {
    if (names[i] && names[i].toLowerCase().includes('4k')) continue;
    pairs.push([names[i], lines[i]]);
  }
  return pairs;
}

function epUrl(ep) {
  const i = String(ep || '').indexOf('$');
  return i >= 0 ? String(ep).slice(i + 1) : '';
}

function cleanNames(txt) {
  return String(txt || '').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim().replace(/^\/+|\/+$/g, '');
}

async function init() {
  // 与 py 一致：从 rdul.js 动态发现图片 host，失败则用静态列表。
  try {
    const res = await axios.get(RDUL_URL, { headers: HEADERS, timeout: 10000, validateStatus: () => true });
    if (res.status === 200 && typeof res.data === 'string' && res.data.includes('vres.')) {
      const hs = [...res.data.matchAll(/"(https?:\/\/[^"]+)"/g)].map((m) => m[1].replace(/\/+$/, '')).filter((h) => h.includes('vres.') || h.includes(':51050'));
      if (hs.length) {
        const seen = new Set();
        imageHosts = [...imageHosts, ...hs].filter((h) => { if (seen.has(h)) return false; seen.add(h); return true; });
        imageHost = imageHosts[0];
      }
    }
  } catch { /* ignore */ }
  return {};
}

async function home() {
  const html = await getText(HOST + '/');
  return { class: CATEGORIES, filters: buildFilters(), list: parseList(html) };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const tid = String(body.id || body.tid || '1');
  const page = pageOf(body.page);
  const ext = extendOf(reqIn);
  const typ = encodeURIComponent(String(ext.type || ''));
  const area = encodeURIComponent(String(ext.area || ''));
  const lang = encodeURIComponent(String(ext.lang || ''));
  const year = encodeURIComponent(String(ext.year || ''));
  const sort = String(ext.sort || '3') || '3';
  const html = await getText(`${HOST}/show/${tid}-${typ}-${area}-${lang}-${year}-${sort}-${page}.html`);
  const items = parseList(html);
  const pagecount = html && html.includes('page-item-next') ? page + 1 : page;
  return { page, pagecount, limit: items.length, total: items.length, list: items };
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const list = [];
  for (const vid of ids.filter(Boolean)) {
    const html = await getText(`${HOST}/detail/${vid}.html`);
    if (!html) continue;
    const $ = load(html);
    // 站点用 CSS 隐藏奇数位 strong（水印），可见标题为偶数位；无水印时退化为第 1 个 strong。
    const strongs = $('.detail-title strong');
    let name = '';
    strongs.each((i, el) => { if (i % 2 === 1) name += $(el).text(); });
    name = name.trim();
    if (!name) name = strongs.first().text().trim();
    const picAttr = $('.detail-pic img:not([data-original*="logo_placeholder"])').first().attr('data-original') || '';
    const desc = $('.detail-desc').first().text().trim();
    const vod = { vod_id: String(vid), vod_name: name, vod_pic: pic(picAttr), vod_content: desc };
    const rows = {};
    $('.detail-info-row').each((_, el) => {
      const k = $(el).find('[class*="detail-info-row-side"]').first().text().trim().replace(/:$/, '');
      const v = $(el).find('[class*="detail-info-row-main"]').first().text().trim();
      if (k && v) rows[k] = v;
    });
    if (rows['导演']) vod.vod_director = cleanNames(rows['导演']);
    if (rows['演员']) vod.vod_actor = cleanNames(rows['演员']);
    if (rows['首映']) { const ym = rows['首映'].match(/(19|20)\d{2}/); if (ym) vod.vod_year = ym[0]; }
    if (rows['备注']) vod.vod_remarks = rows['备注'];
    const tags = [];
    $('a.detail-tags-item').each((_, el) => { const t = $(el).text().trim(); if (t) tags.push(t); });
    if (tags.length) {
      if (!vod.vod_year) { const ym = tags[0].match(/(19|20)\d{2}/); if (ym) vod.vod_year = ym[0]; }
      if (tags.length > 1) vod.vod_area = tags[1];
      if (tags.length > 2) vod.vod_type = tags.slice(2).join('/');
    }
    let lines = playLines($);
    if (!lines.length) continue;
    // 只探测少量线路的首集；非直连线路仍保留给 App 手动切换。
    const firstEp = epUrl(lines[0][1][0]);
    if (!(await playable(firstEp))) {
      for (let i = 1; i < Math.min(lines.length, 8); i++) {
        const ep = epUrl(lines[i][1][0]);
        if (await playable(ep)) { const hit = lines.splice(i, 1)[0]; lines.unshift(hit); break; }
      }
    }
    vod.vod_play_from = lines.map(([n]) => n).join('$$$');
    vod.vod_play_url = lines.map(([, eps]) => eps.join('#')).join('$$$');
    list.push(vod);
  }
  return { list };
}

async function play(reqIn) {
  const id = String(bodyOf(reqIn).id || '').trim();
  const url = fix(id);
  const html = await getText(url);
  let playUrl = '';
  if (html) {
    const pats = [
      /playSource\s*=\s*\{[^}]*?src:\s*"([^"]+)"/,
      /(https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*)/,
      /(https?:\/\/[^\s"'<>]+\.(?:mp4|flv|mkv|webm)[^\s"'<>]*)/,
    ];
    for (const pat of pats) {
      const m = html.match(pat);
      if (m) { playUrl = m[1]; break; }
    }
  }
  playUrl = fix(playUrl);
  if (!playUrl) return { parse: 0, url: '', message: '未提取到直链' };
  return { parse: 0, url: playUrl, header: { 'User-Agent': UA, Referer: HOST + '/' } };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const page = pageOf(body.page);
  const wd = String(body.wd || '').trim();
  if (!wd) return { page, pagecount: page, limit: 0, total: 0, list: [] };
  const k = encodeURIComponent(wd);
  const items = [];
  const h1 = await getText(`${HOST}/search?k=${k}`);
  const tm = (h1 || '').match(/name="t"\s+value="([^"]+)"/);
  if (tm) {
    let url = `${HOST}/search?k=${k}&t=${encodeURIComponent(tm[1])}`;
    if (page !== 1) url += '&page=' + page;
    const h2 = await getText(url);
    if (h2) {
      const $ = load(h2);
      $('a.search-result-item').each((_, el) => {
        const a = $(el);
        const m = (a.attr('href') || '').match(/\/detail\/(\d+)\.html/);
        if (!m) return;
        const name = a.find('[class*="title"]').first().text().trim();
        if (!name) return;
        const picAttr = a.find('img:not([data-original*="logo_placeholder"])').first().attr('data-original') || '';
        items.push({ vod_id: m[1], vod_name: name, vod_pic: pic(picAttr) });
      });
    }
  }
  return { page, pagecount: items.length ? page + 1 : page, limit: items.length, total: items.length, list: items };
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
