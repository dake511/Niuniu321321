// 片库 — Local JS spider（CatPaw）
// 来源：TVBox py https://clun.top/py/pianku4k.py（298 行，现拉）
// 数据源：https://4k01.pianku.online，普通抓取，无加密。
// 详情：播放页 var player_aaaa 里的 url 若是视频页（非直链），按 py 把线路换成
// 8 条第三方解析（/player/?url= 实时抓 data-prefix/data-name，失败用内置 fallback），
// 每条解析线路共用最长的一组选集；play 时把解析前缀 + 外链拼成解析地址返回。
// 搜索：本站搜索要过滑块验证码（SlideCaptcha.php），按 py 移植求解器：
// 取 240x450 调色板 PNG，逐列算上下半区亮度差，滑窗 50 找缺口 x，再 check + verify。
// PNG 的 IDAT 是 zlib 流，这里用纯 JS 实现 inflate（RFC 1951），不引额外包。
// 注意：py 里拿不到直链时返回 parse:1 交给播放器；按猫源规范，真正提取失败时
// 返回 parse:0 + 空 url + message，只有确实拿到解析地址时才按 py 返回 parse:1。
import axios from 'axios';
import { load } from 'cheerio';

const KEY = 'py_pianku4k';
const NAME = '片库';
const HOST = 'https://4k01.pianku.online';
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36';
const HEADERS = { 'User-Agent': UA, Referer: HOST + '/' };

const CATEGORIES = [
  { type_id: '20', type_name: '电影' },
  { type_id: '37', type_name: '剧集' },
  { type_id: '43', type_name: '动漫' },
  { type_id: '45', type_name: '综艺' },
  { type_id: '47', type_name: 'B站' },
  { type_id: '21', type_name: '动作片' },
  { type_id: '22', type_name: '喜剧片' },
  { type_id: '23', type_name: '爱情片' },
];

const PLINES_FALLBACK = [
  ['自营', 'https://svip.qlplayer.cyou/?url='],
  ['闪电', 'https://bfq.txnp.cn/excessive?url='],
  ['七哥', 'https://jx.nnxv.cn/tv.php?url='],
  ['极速', 'https://jx.2s0.cn/player/?url='],
  ['七七', 'https://jx.77flv.cc/?url='],
  ['Super', 'https://super.playr.top/?url='],
  ['盘古', 'https://www.pangujiexi.com/jiexi/?url='],
  ['冰豆', 'https://bd.jx.cn/?url='],
];
const DIRECT_RE = /\.(m3u8|mp4|flv|mkv|webm)(\?|$)/i;

// 简易 cookie jar：py 用 requests.Session 保持 cookie（验证码流程需要），这里手动透传。
let cookieHeader = '';
let plinesCache = [];
let plinesTs = 0;
let searchOkUntil = 0; // 秒级时间戳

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

function cookieHeaders() {
  const h = { ...HEADERS };
  if (cookieHeader) h.Cookie = cookieHeader;
  return h;
}

async function getText(url, timeout = 15000) {
  try {
    const res = await axios.get(url, { headers: cookieHeaders(), timeout, validateStatus: () => true });
    storeCookies(res);
    if (res.status !== 200) return null;
    return typeof res.data === 'string' ? res.data : String(res.data || '');
  } catch {
    return null;
  }
}

async function getBytes(url, timeout = 15000) {
  try {
    const res = await axios.get(url, { headers: cookieHeaders(), timeout, responseType: 'arraybuffer', validateStatus: () => true });
    storeCookies(res);
    if (res.status !== 200 || !res.data) return null;
    return Buffer.from(res.data);
  } catch {
    return null;
  }
}

async function postForm(url, data, timeout = 15000) {
  try {
    const res = await axios.post(url, new URLSearchParams(data), { headers: cookieHeaders(), timeout, validateStatus: () => true });
    storeCookies(res);
    if (res.status !== 200) return null;
    return typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
  } catch {
    return null;
  }
}

// ---------- 纯 JS inflate（RFC 1951，raw deflate），供验证码 PNG 的 IDAT 解压 ----------
function inflateRaw(input) {
  let bitPos = 0;
  function readBit() {
    const byte = input[bitPos >> 3] || 0;
    const bit = (byte >> (bitPos & 7)) & 1;
    bitPos += 1;
    return bit;
  }
  function readBits(n) {
    let v = 0;
    for (let i = 0; i < n; i++) v |= readBit() << i;
    return v;
  }
  function build(lengths) {
    const maxBits = lengths.length ? Math.max(...lengths) : 0;
    const count = new Array(maxBits + 1).fill(0);
    for (const l of lengths) if (l) count[l] += 1;
    const offs = new Array(maxBits + 1).fill(0);
    for (let i = 1; i <= maxBits; i++) offs[i] = offs[i - 1] + count[i - 1];
    const symbols = new Array(lengths.length);
    for (let sym = 0; sym < lengths.length; sym++) {
      if (lengths[sym]) symbols[offs[lengths[sym]]++] = sym;
    }
    return {
      decode() {
        let code = 0;
        let first = 0;
        let index = 0;
        for (let len = 1; len <= maxBits; len++) {
          code |= readBit();
          const cnt = count[len];
          if (code - first < cnt) return symbols[index + (code - first)];
          index += cnt;
          first = (first + cnt) << 1;
          code <<= 1;
        }
        throw new Error('invalid huffman code');
      },
    };
  }
  const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const out = [];
  let finalBlock = false;
  while (!finalBlock) {
    finalBlock = readBit() === 1;
    const type = readBits(2);
    if (type === 0) {
      bitPos = (bitPos + 7) & ~7;
      const bytePos = bitPos >> 3;
      const len = (input[bytePos] || 0) | ((input[bytePos + 1] || 0) << 8);
      for (let i = 0; i < len; i++) out.push(input[bytePos + 4 + i] || 0);
      bitPos = (bytePos + 4 + len) << 3;
    } else {
      let lit;
      let dist;
      if (type === 1) {
        const litLen = new Array(288);
        for (let i = 0; i < 144; i++) litLen[i] = 8;
        for (let i = 144; i < 256; i++) litLen[i] = 9;
        for (let i = 256; i < 280; i++) litLen[i] = 7;
        for (let i = 280; i < 288; i++) litLen[i] = 8;
        lit = build(litLen);
        dist = build(new Array(30).fill(5));
      } else if (type === 2) {
        const hlit = readBits(5) + 257;
        const hdist = readBits(5) + 1;
        const hclen = readBits(4) + 4;
        const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
        const clLen = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) clLen[order[i]] = readBits(3);
        const cl = build(clLen);
        const lengths = new Array(hlit + hdist).fill(0);
        let i = 0;
        while (i < hlit + hdist) {
          const sym = cl.decode();
          if (sym < 16) { lengths[i++] = sym; }
          else if (sym === 16) {
            const rep = readBits(2) + 3;
            const prev = lengths[i - 1];
            for (let j = 0; j < rep; j++) lengths[i++] = prev;
          } else if (sym === 17) {
            const rep = readBits(3) + 3;
            for (let j = 0; j < rep; j++) lengths[i++] = 0;
          } else {
            const rep = readBits(7) + 11;
            for (let j = 0; j < rep; j++) lengths[i++] = 0;
          }
        }
        lit = build(lengths.slice(0, hlit));
        dist = build(lengths.slice(hlit));
      } else {
        throw new Error('invalid block type');
      }
      for (;;) {
        const sym = lit.decode();
        if (sym < 256) { out.push(sym); }
        else if (sym === 256) { break; }
        else {
          const li = sym - 257;
          const len = LEN_BASE[li] + readBits(LEN_EXTRA[li]);
          const dsym = dist.decode();
          const d = DIST_BASE[dsym] + readBits(DIST_EXTRA[dsym]);
          let from = out.length - d;
          for (let j = 0; j < len; j++) out.push(out[from + j]);
        }
      }
    }
  }
  return Uint8Array.from(out);
}

// ---------- 滑块验证码：从 240x450 调色板 PNG 里找缺口 x（与 py 的 _png_x 一致） ----------
function pngSlideX(data) {
  let j = -1;
  for (let i = 0; i + 4 <= data.length; i++) {
    if (data[i] === 0x89 && data[i + 1] === 0x50 && data[i + 2] === 0x4e && data[i + 3] === 0x47) { j = i; break; }
  }
  if (j < 0) return null;
  if (j > 0) data = data.subarray(j);
  let pos = 8;
  let pal = null;
  const idatParts = [];
  let w = 0;
  let h = 0;
  while (pos + 8 <= data.length) {
    const ln = data.readUInt32BE(pos);
    const typ = String.fromCharCode(data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]);
    const chunk = data.subarray(pos + 8, pos + 8 + ln);
    if (typ === 'IHDR') { w = chunk.readUInt32BE(0); h = chunk.readUInt32BE(4); }
    else if (typ === 'PLTE') pal = chunk;
    else if (typ === 'IDAT') idatParts.push(chunk);
    else if (typ === 'IEND') break;
    pos += 12 + ln;
  }
  if (!pal || !idatParts.length || w !== 240 || h !== 450) return null;
  let raw;
  try {
    const z = Buffer.concat(idatParts);
    if ((z[0] & 0x0f) !== 8) return null;
    raw = inflateRaw(z.subarray(2, z.length - 4));
  } catch {
    return null;
  }
  const ch = 1;
  const stride = w * ch;
  const rows = [];
  let prev = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p]; p += 1;
    const line = new Uint8Array(raw.subarray(p, p + stride)); p += stride;
    if (f === 1) {
      for (let i = ch; i < stride; i++) line[i] = (line[i] + line[i - ch]) & 255;
    } else if (f === 2) {
      for (let i = 0; i < stride; i++) line[i] = (line[i] + prev[i]) & 255;
    } else if (f === 3) {
      for (let i = 0; i < stride; i++) {
        const a = i >= ch ? line[i - ch] : 0;
        line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255;
      }
    } else if (f === 4) {
      for (let i = 0; i < stride; i++) {
        const a = i >= ch ? line[i - ch] : 0;
        const b = prev[i];
        const c = i >= ch ? prev[i - ch] : 0;
        const pp = a + b - c;
        const pa = Math.abs(pp - a);
        const pb = Math.abs(pp - b);
        const pc = Math.abs(pp - c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
        line[i] = (line[i] + pr) & 255;
      }
    } else if (f !== 0) {
      return null;
    }
    rows.push(line);
    prev = line;
  }
  const lum = [];
  for (let i = 0; i + 2 < pal.length; i += 3) lum.push(Math.floor((pal[i] * 299 + pal[i + 1] * 587 + pal[i + 2] * 114) / 1000));
  const th = Math.floor(h / 3);
  const col = new Array(w).fill(0);
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = 0; y < th; y++) s += Math.abs(lum[rows[y][x]] - lum[rows[y + 2 * th][x]]);
    col[x] = s;
  }
  let best = 0;
  let bs = -1;
  const W = 50;
  for (let i = 0; i + W <= w; i++) {
    let s = 0;
    for (let k = 0; k < W; k++) s += col[i + k];
    if (s > bs) { bs = s; best = i; }
  }
  return best;
}

function hasPngSig(buf) {
  if (!buf || buf.length < 4) return false;
  return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

// 搜索前置：滑块验证码过关（与 py 的 _search_pass 一致，最多 10 次尝试）。
async function searchPass() {
  if (Date.now() / 1000 < searchOkUntil - 30) return true;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const buf = await getBytes(`${HOST}/SlideCaptcha.php?action=get&t=${Date.now() / 1000}`);
      if (!buf || !hasPngSig(buf.subarray(0, 60))) continue;
      const x = pngSlideX(buf);
      if (x === null || x === undefined) continue;
      const c = await getText(`${HOST}/SlideCaptcha.php?action=check&x=${x}&t=${Date.now() / 1000}`);
      if (!c || c.trim() !== 'ok') continue;
      const v = await postForm(`${HOST}/verify/search_complete.html`, { source: 'search' });
      let d = {};
      try { d = JSON.parse(v || '{}'); } catch { /* ignore */ }
      if (String(d.code ?? '') === '1') {
        searchOkUntil = Date.now() / 1000 + parseInt(d.expires || '300', 10);
        return true;
      }
    } catch { /* continue */ }
  }
  return false;
}

// 解析线路：实时从 /player/?url= 抓 data-prefix/data-name，1 小时缓存，失败用内置 fallback。
async function parseLines() {
  if (plinesCache.length && Date.now() - plinesTs < 3600 * 1000) return plinesCache;
  try {
    const h = await getText(`${HOST}/player/?url=https://v.qq.com/x/cover/mzc002008kq4b47/f4102rcpbqv.html`);
    const m = h ? [...h.matchAll(/data-prefix="([^"]+)"\s+data-name="([^"]+)"/g)] : [];
    if (m.length) {
      plinesCache = m.map(([, p, n]) => [String(n).trim(), p]).filter(([n, p]) => n && p);
      plinesTs = Date.now();
      return plinesCache;
    }
  } catch { /* fall through */ }
  return PLINES_FALLBACK;
}

// 从播放页提取 player_aaaa 里的外链 url。
async function outerUrl(vodplayUrl) {
  try {
    const h = await getText(vodplayUrl);
    if (!h) return '';
    const m = h.match(/var\s+player_aaaa\s*=\s*(\{.*?\})/);
    if (!m) return '';
    return (JSON.parse(m[1]).url || '').replace(/\\\//g, '/');
  } catch {
    return '';
  }
}

function parseCards(html) {
  if (!html) return [];
  const $ = load(html);
  const out = [];
  const seen = new Set();
  $('.vod-item a[href*="/voddetail/"]').each((_, el) => {
    const a = $(el);
    const m = (a.attr('href') || '').match(/\/voddetail\/(\d+)\.html/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    const name = (a.attr('title') || a.find('h4.title').first().text() || '').trim();
    if (!name) return;
    const img = a.find('img').first();
    const pic = fix(img.length ? img.attr('src') || '' : '');
    const rem = a.find('span.remarks').first().text().trim() || a.find('p.subtitle').first().text().trim();
    out.push({ vod_id: m[1], vod_name: name, vod_pic: pic, vod_remarks: rem });
  });
  return out;
}

async function init() {
  return {};
}

async function home() {
  return { class: CATEGORIES, list: parseCards(await getText(HOST + '/')), filters: {} };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const tid = String(body.id || body.tid || '20');
  const pg = pageOf(body.page);
  const url = pg <= 1 ? `${HOST}/vodtype/${tid}.html` : `${HOST}/vodtype/${tid}-${pg}.html`;
  const html = await getText(url);
  const items = parseCards(html);
  let pc = pg;
  if (html) {
    const m = html.match(new RegExp(`/vodtype/${String(tid).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)\\.html" title="尾页"`));
    if (m) pc = parseInt(m[1], 10);
    else if (html.includes('下一页')) pc = pg + 1;
  }
  return { page: pg, pagecount: pc, limit: items.length, total: items.length, list: items };
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const result = { list: [] };
  for (const vid of ids.filter(Boolean)) {
    try {
      const html = await getText(`${HOST}/voddetail/${vid}.html`);
      if (!html) continue;
      const $ = load(html);
      // py 取 h1 的直接文本子节点（不含 span.detail-remarks 里的备注），
      // cheerio 的 .text() 会把子孙文本全拼上，必须只取文本节点。
      const titleEl = $('.detail-title').first();
      const name = titleEl.contents().filter((_, el) => el.type === 'text').text().trim() || titleEl.text().trim();
      if (!name) continue;
      const rem = $('.detail-title .detail-remarks').first().text().trim();
      const img = $('.detail-poster img').first();
      const pic = fix(img.length ? img.attr('src') || '' : '');
      const meta = [
        $('.detail-meta').eq(0).text().trim(),
        $('.detail-meta').eq(1).text().trim(),
        $('.detail-meta').eq(2).text().trim(),
      ];
      const area = (meta[0].match(/地区：([^\s]+)/) || [])[1] || '';
      const year = (meta[0].match(/年份：(\d+)/) || [])[1] || '';
      const director = meta[1].replace('导演：', '').trim();
      const actor = meta[2].replace('主演：', '').trim();
      const desc = $('.detail-desc p').first().text().trim();
      const first = ($('a.btn-play').first().attr('href') || $('a[href*="/vodplay/"]').first().attr('href') || '');
      const sources = [];
      const episodes = [];
      // 先解析播放页的线路面板，再解析详情页本身（与 py 一致，播放页优先）。
      const trees = [];
      if (first) {
        const ph = await getText(fix(first));
        if (ph) trees.push(load(ph));
      }
      trees.push($);
      for (const t of trees) {
        const mp = {};
        t('span.source-tab-item').each((_, el) => {
          const n = t(el).text().trim();
          const tg = (t(el).attr('data-target') || '').trim();
          if (n && tg) mp[tg] = n;
        });
        t('div.source-pane').each((_, pane) => {
          const eps = [];
          t(pane).find('a[href*="/vodplay/"]').each((__, a) => {
            const n = (t(a).attr('title') || t(a).text() || '').trim() || '正片';
            eps.push(n + '$' + fix(t(a).attr('href') || ''));
          });
          if (eps.length) {
            const grp = mp[t(pane).attr('id') || ''] || ('线路' + (sources.length + 1));
            const v = eps.join('#');
            if (v && (!episodes.length || episodes[episodes.length - 1] !== v || sources[sources.length - 1] !== grp)) {
              sources.push(grp);
              episodes.push(v);
            }
          }
        });
        if (sources.length) break;
      }
      if (!sources.length && first) {
        sources.push('正片');
        episodes.push('正片$' + fix(first));
      }
      if (!sources.length) continue;
      const plines = await parseLines();
      const canon = episodes.reduce((a, b) => (b.split('#').length > a.split('#').length ? b : a), episodes[0] || '');
      const eps = canon ? canon.split('#') : [];
      const firstEpUrl = (eps.length && eps[0].includes('$')) ? eps[0].slice(eps[0].indexOf('$') + 1) : fix(first);
      const outer = await outerUrl(firstEpUrl);
      const vod = {
        vod_id: String(vid), vod_name: name, vod_pic: pic, vod_remarks: rem,
        vod_area: area, vod_year: year, vod_director: director, vod_actor: actor, vod_content: desc,
      };
      if (plines.length && outer.startsWith('http') && !DIRECT_RE.test(outer)) {
        vod.vod_play_from = plines.map(([n]) => n).join('$$$');
        vod.vod_play_url = plines.map(() => canon).join('$$$');
      } else {
        vod.vod_play_from = sources.join('$$$');
        vod.vod_play_url = episodes.join('$$$');
      }
      result.list.push(vod);
    } catch { /* continue */ }
  }
  return result;
}

async function play(reqIn) {
  const body = bodyOf(reqIn);
  const flag = String(body.flag || '');
  const url = fix(String(body.id || ''));
  const plines = await parseLines();
  const plineMap = new Map(plines.map(([n, p]) => [n, p]));
  if (plineMap.has(flag) && url.startsWith('http') && url.includes('4k01.pianku.online/vodplay/')) {
    const outer = await outerUrl(url);
    if (outer.startsWith('http') && !DIRECT_RE.test(outer)) {
      let target = outer;
      try {
        const raw = decodeURIComponent(url);
        if (raw.includes('/player/?url=')) target = decodeURIComponent(raw.split('/player/?url=')[1].split('&')[0]);
      } catch { /* keep outer */ }
      // 解析地址是第三方解析页，按 py 返回 parse:1 + jx:1（客户端解析/嗅探）。
      return { parse: 1, jx: 1, url: plineMap.get(flag) + encodeURIComponent(target), header: HEADERS };
    }
  }
  if (url.includes('/player/?url=') || [...plineMap.values()].some((p) => url.includes(p.replace(/^https?:\/\//, '').split('/')[0]))) {
    return { parse: 1, jx: 1, url, header: HEADERS };
  }
  const html = await getText(url);
  if (html) {
    const m = html.match(/var\s+player_aaaa\s*=\s*(\{.*?\})/);
    if (m) {
      try {
        const d = JSON.parse(m[1]);
        const u = (d.url || '').replace(/\\\//g, '/');
        if (u.startsWith('http')) {
          if (DIRECT_RE.test(u)) return { parse: 0, url: u, header: HEADERS };
          return { parse: 1, url: u, header: HEADERS };
        }
      } catch { /* fall through */ }
    }
    const m2 = html.match(/(https?:\/\/[^\s"']+\.m3u8[^\s"']*)/);
    if (m2) return { parse: 0, url: m2[1], header: HEADERS };
  }
  return { parse: 0, url: '', message: '未提取到直链' };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const page = pageOf(body.page);
  const wd = String(body.wd || '').trim();
  if (!wd) return { page, pagecount: page, limit: 0, total: 0, list: [] };
  if (!(await searchPass())) return { page, pagecount: page, limit: 0, total: 0, list: [] };
  const html = await getText(`${HOST}/vodsearch/${encodeURIComponent(wd)}-------------.html`);
  const list = parseCards(html);
  return { page, pagecount: list.length ? page + 1 : page, limit: list.length, total: list.length, list };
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
