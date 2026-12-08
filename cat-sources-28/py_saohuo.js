import axios from 'axios';
import { load } from 'cheerio';

const KEY = 'py_saohuo';
const NAME = '骚火影视';
const HOST = 'https://shdy5.us';
const UA = 'Mozilla/5.0';

const CATEGORIES = [
  { type_id: '1', type_name: '电影' },
  { type_id: '10', type_name: '科幻' },
  { type_id: '11', type_name: '战争' },
  { type_id: '12', type_name: '犯罪' },
  { type_id: '13', type_name: '动画' },
  { type_id: '14', type_name: '奇幻' },
  { type_id: '15', type_name: '剧情' },
  { type_id: '16', type_name: '冒险' },
  { type_id: '17', type_name: '悬疑' },
  { type_id: '18', type_name: '惊悚' },
  { type_id: '19', type_name: '其它' },
  { type_id: '2', type_name: '电视剧' },
  { type_id: '20', type_name: '大陆剧' },
  { type_id: '21', type_name: '港剧' },
  { type_id: '22', type_name: '韩剧' },
  { type_id: '23', type_name: '美剧' },
  { type_id: '24', type_name: '日剧' },
  { type_id: '25', type_name: '英剧' },
  { type_id: '26', type_name: '台剧' },
  { type_id: '27', type_name: '其它剧' },
  { type_id: 'top', type_name: '排行榜' },
  { type_id: 'new', type_name: '最近更新' },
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

async function getText(url, referer) {
  const headers = { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: referer || 'https://www.baidu.com/' };
  for (let i = 0; i < 3; i++) {
    try {
      const r = await axios.get(url, { headers, timeout: 15000 });
      return typeof r.data === 'string' ? r.data : String(r.data || '');
    } catch {
      if (i === 2) break;
      await new Promise((res) => setTimeout(res, 1500));
    }
  }
  return '';
}

async function postJson(url, payload, referer) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await axios.post(url, payload, {
        headers: { 'Content-Type': 'application/json', Referer: referer },
        timeout: 20000,
      });
      if (r.status === 200) return r.data || {};
    } catch {
      // retry
    }
    if (i === 2) break;
    await new Promise((res) => setTimeout(res, 1500));
  }
  return {};
}

function cards(html) {
  if (!html) return [];
  const $ = load(html);
  const out = [];
  const seen = new Set();
  $('ul[class*="v_list"] li').each((_, li) => {
    const a = $(li).find('a[href*="/movie/"]').first();
    if (!a.length) return;
    const m = (a.attr('href') || '').match(/\/movie\/(\d+)\.html/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    const img = a.find('img').first();
    const pic = img.attr('data-original') || img.attr('src') || '';
    const title = (a.attr('title') || '').trim() || (img.attr('alt') || '').trim();
    if (!title) return;
    const rem = $(li).find('[class*="v_note"]').first().text().trim();
    out.push({ vod_id: m[1], vod_name: title, vod_pic: fix(pic), vod_remarks: rem });
  });
  return out;
}

function textTop(html) {
  if (!html) return [];
  const $ = load(html);
  const out = [];
  const seen = new Set();
  $('[class*="text_list"] li').each((_, li) => {
    const a = $(li).find('a[href*="/movie/"]').first();
    if (!a.length) return;
    const m = (a.attr('href') || '').match(/\/movie\/(\d+)\.html/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    const title = a.text().trim() || (a.attr('title') || '').trim();
    if (!title) return;
    const rem = $(li).find('[class*="v_note"]').first().text().trim();
    out.push({ vod_id: m[1], vod_name: title, vod_pic: '', vod_remarks: rem });
  });
  return out;
}

async function init() { return {}; }

async function home() {
  const list = cards(await getText(HOST));
  return { class: CATEGORIES, list, filters: {} };
}

async function category(req) {
  const body = bodyOf(req);
  const pg = pageOf(body.page);
  const tid = String(body.id || '1');
  if (tid === 'top' || tid === 'new') {
    const list = textTop(await getText(`${HOST}/${tid}.html`));
    return { page: pg, pagecount: 9999, limit: 24, total: 999999, list };
  }
  const url = pg === 1 ? `${HOST}/list/${tid}.html` : `${HOST}/list/${tid}-${pg}.html`;
  const list = cards(await getText(url));
  return { page: pg, pagecount: 9999, limit: 24, total: 999999, list };
}

async function detail(req) {
  const ids = Array.isArray(bodyOf(req).id) ? bodyOf(req).id : [bodyOf(req).id];
  const list = [];
  for (const rawId of ids.filter(Boolean)) {
    const vid = String(rawId);
    const html = await getText(`${HOST}/movie/${vid}.html`);
    if (!html) continue;
    const $ = load(html);
    const name = $('h1[class*="v_title"] a').first().text().trim() || $('h1[class*="v_title"]').first().text().trim();
    const bgStyle = $('[class*="m_background"]').first().attr('style') || '';
    const pm = bgStyle.match(/url\(["']?([^"')]+)/);
    let pic = pm ? pm[1] : '';
    if (!pic) {
      pic = $('[class*="v_info"] img').attr('data-original') || $('[class*="v_info"] img').attr('src') || '';
    }
    const froms = $('[class*="from_list"] li').map((_, li) => $(li).text().trim()).get().filter(Boolean);
    const liBlocks = [];
    $('#play_link > li, [class*="play_list"] > li').each((_, li) => {
      const eps = [];
      $(li).find('a[href*="/play/"]').each((_, el) => {
        const a = $(el);
        const nm = a.text().trim() || '播放';
        eps.push(`${nm}$${fix(a.attr('href') || '')}`);
      });
      if (eps.length) liBlocks.push(eps.join('#'));
    });
    if (!liBlocks.length) {
      const eps = [];
      $('[class*="play_list"] a[href*="/play/"]').each((_, el) => {
        const a = $(el);
        eps.push(`${a.text().trim() || '0'}$${fix(a.attr('href') || '')}`);
      });
      if (eps.length) liBlocks.push(eps.join('#'));
    }
    if (!liBlocks.length) continue;
    let sources = froms.length ? froms : ['线路1'];
    if (liBlocks.length === 1 && froms.length > 1) sources = ['线路1'];
    const info = {
      vod_id: vid,
      vod_name: name,
      vod_pic: fix(pic),
      vod_play_from: sources.join('$$$'),
      vod_play_url: liBlocks.join('$$$'),
    };
    const meta = html.match(/<\/h1>.*?<p>(.*?)<\/p>/s);
    if (meta) {
      let txt = meta[1].replace(/<[^>]+>/g, '');
      txt = txt.replace(/\s*剧情[简繁]?介.*$/, '');
      const fac = (ck) => {
        const m2 = txt.match(new RegExp(`${ck}\\s*[:：]\\s*([^/|<]+)`));
        return m2 ? m2[1].trim() : '';
      };
      info.vod_director = fac('导演');
      info.vod_actor = fac('主演');
      info.vod_remarks = fac('状态');
      let segs = txt.split(/[/|]/).map((s) => s.trim()).filter(Boolean);
      segs = segs.filter((s) => !/^[\d.]+分$/.test(s));
      const year = segs.find((s) => /^(19|20)\d{2}$/.test(s)) || '';
      const rest = segs.filter((s) => s !== year && !s.includes('导演') && !s.includes('主演') && !s.includes('状态'));
      if (segs.length > 0) {
        info.vod_area = rest[0] || info.vod_area || '';
        info.vod_class = rest[1] || info.vod_class || '';
        info.vod_year = year;
      }
    }
    list.push(info);
  }
  return { list };
}

function grabM3u8(html) {
  if (!html) return '';
  const pats = [
    /(https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*)/,
    /["'](https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*)["']/,
    /(?:player_?\w+|url)\s*[:=]\s*["']([^"']+\.m3u8[^"']*)["']/,
    /var\s+\w+\s*=\s*["']([^"']+\.m3u8[^"']*)["']/,
  ];
  for (const pat of pats) {
    const m = html.match(pat);
    if (!m) continue;
    const u = m[1];
    if (u.startsWith('//')) return 'https:' + u;
    if (u.startsWith('http')) return u;
  }
  return '';
}

async function hhjxResolve(pgsrc, referer) {
  try {
    const html = await getText(pgsrc, referer);
    const bs = (html || '').match(/__HHJX_BOOTSTRAP__=(\{.*?\});/s);
    if (!bs) return '';
    const cfg = JSON.parse(bs[1]);
    const host = pgsrc.match(/(https?:\/\/[^/]+)/)[1];
    const payload = { url: cfg.url, t: cfg.t, key: cfg.key, client_fallback: false };
    const j = await postJson(host + '/api/parse', payload, pgsrc);
    if (j.ext === 'youku') return '';
    return (j.ok || j.code === 200) ? (j.url || '') : '';
  } catch {
    return '';
  }
}

async function play(req) {
  const id = String(bodyOf(req).id || '').trim();
  const url = fix(id);
  const html = await getText(url);
  let playUrl = html ? grabM3u8(html) : '';
  if (!playUrl) {
    const fr = (html || '').match(/<iframe[^>]+src=["']?([^>"'\s]+)/);
    if (fr) {
      const fsrc = fix(String(fr[1]));
      playUrl = fsrc.includes('.m3u8') ? fsrc : '';
      if (!playUrl && fsrc.includes('hhjx.hhplayer.com')) {
        playUrl = await hhjxResolve(fsrc, url);
      }
      let h2 = '';
      if (!playUrl) {
        h2 = await getText(fsrc, url);
        playUrl = grabM3u8(h2);
      }
      if (!playUrl) {
        h2 = h2 || (await getText(fsrc, url));
        const mm = h2.match(/["']?(https?:\/\/[^\s"']+\.(?:mp4|mkv|flv)[^\s"']*)["']/);
        playUrl = mm ? mm[1] : '';
      }
    }
  }
  if (playUrl && !playUrl.includes('http://') && !playUrl.includes('https://')) playUrl = '';
  if (playUrl && !playUrl.startsWith('http')) {
    const mm = playUrl.match(/(https?:\/\/[^\s"']+)/);
    playUrl = mm ? mm[1] : playUrl;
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
  if (!wd) return { page: pg, pagecount: pg, limit: 24, total: 0, list: [] };
  // py：/s/{key}----------.html（10 个短横线）
  const list = cards(await getText(`${HOST}/s/${encodeURIComponent(wd)}----------.html`));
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
