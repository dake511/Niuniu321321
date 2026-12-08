// 豆瓣首页 — Local JS spider（CatPaw）
// 来源：TVBox py ~/workspace/douban-py/douban.py（268 行）
// 数据源：豆瓣 rexxar 接口（https://m.douban.com/rexxar/api/v2/），无需登录、无加密。
// 注意：豆瓣是发现源，只有榜单/搜索，没有可播片源。detail 不编造播放地址，
// play 如实返回空 url + 说明。
import axios from 'axios';

const KEY = 'jueson';
const NAME = '豆瓣首页';
const HOST = 'https://m.douban.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) '
  + 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 '
  + 'Mobile/15E148 Safari/604.1';
const PAGE_SIZE = 20;

// 分类：type_id -> (名称, rexxar kind, type 参数)，与 py 的 CATS 一致
const CATS = [
  { type_id: 'movie_hot', type_name: '热门电影', kind: 'movie', type: '' },
  { type_id: 'tv_hot', type_name: '热门剧集', kind: 'tv', type: '' },
  { type_id: 'tv_domestic', type_name: '国产剧', kind: 'tv', type: 'tv_domestic' },
  { type_id: 'tv_american', type_name: '欧美剧', kind: 'tv', type: 'tv_american' },
  { type_id: 'tv_japanese', type_name: '日剧', kind: 'tv', type: 'tv_japanese' },
  { type_id: 'tv_korean', type_name: '韩剧', kind: 'tv', type: 'tv_korean' },
  { type_id: 'tv_animation', type_name: '动画', kind: 'tv', type: 'tv_animation' },
  { type_id: 'tv_documentary', type_name: '纪录片', kind: 'tv', type: 'tv_documentary' },
];

const HEADERS = {
  'User-Agent': UA,
  Referer: 'https://m.douban.com/',
};

function bodyOf(req) {
  return req?.body || {};
}

function pageOf(value) {
  const page = Number.parseInt(value, 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 豆瓣对连续请求会偶发限流：失败时退避重试 2 次（与 py 的 _get_json 一致）
async function getJson(url, params) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await axios.get(url, { params, headers: HEADERS, timeout: 15000 });
      if (res.status === 200) return res.data;
      lastErr = new Error('HTTP ' + res.status);
    } catch (err) {
      lastErr = err;
    }
    await sleep(1000 * (attempt + 1));
  }
  throw lastErr;
}

function catOf(tid) {
  return CATS.find((c) => c.type_id === tid) || CATS[0];
}

function itemToVod(it) {
  const pic = it?.pic || {};
  const rating = it?.rating || {};
  const val = rating.value;
  let remarks = val != null ? String(val) : '';
  const sub = it?.card_subtitle || '';
  if (sub) remarks = remarks ? remarks + ' | ' + sub : sub;
  return {
    vod_id: String(it?.id || ''),
    vod_name: it?.title || '',
    vod_pic: pic.normal || pic.large || '',
    vod_remarks: remarks,
    vod_year: '',
    vod_area: '',
    vod_actor: '',
    vod_director: '',
    vod_content: '',
  };
}

async function fetchList(tid, pg) {
  const cat = catOf(tid);
  const start = (pg - 1) * PAGE_SIZE;
  const params = { start, count: PAGE_SIZE };
  if (cat.type) params.type = cat.type;
  let data;
  try {
    data = await getJson(`${HOST}/rexxar/api/v2/subject/recent_hot/${cat.kind}`, params);
  } catch {
    return { vods: [], total: 0, pagecount: 1 };
  }
  const items = data?.items || [];
  let total = 0;
  try {
    total = parseInt(data?.total, 10) || 0;
  } catch {
    total = 0;
  }
  const pagecount = total ? Math.ceil(total / PAGE_SIZE) : 1;
  const vods = items.filter((it) => it?.id).map(itemToVod);
  return { vods, total, pagecount };
}

async function init() {
  return {};
}

async function home() {
  const classes = CATS.map((c) => ({ type_id: c.type_id, type_name: c.type_name }));
  const { vods } = await fetchList('movie_hot', 1);
  return { class: classes, list: vods, filters: {} };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const page = pageOf(body.page);
  const tid = String(body.id || body.tid || 'movie_hot');
  const { vods, total, pagecount } = await fetchList(tid, page);
  return { page, pagecount, limit: PAGE_SIZE, total, list: vods };
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const list = [];
  for (const rawId of ids.filter(Boolean)) {
    const sid = String(rawId);
    let d;
    try {
      d = await getJson(`${HOST}/rexxar/api/v2/subject/${sid}`);
    } catch {
      continue;
    }
    if (!d || !d.id) continue;
    const pic = d.pic || {};
    const rating = d.rating || {};
    const val = rating.value;
    const remarks = val != null ? String(val) : '';
    const directors = (d.directors || []).map((a) => a?.name || '').filter(Boolean);
    const actors = (d.actors || []).map((a) => a?.name || '').filter(Boolean);
    const genres = d.genres || [];
    list.push({
      vod_id: String(d.id || sid),
      vod_name: d.title || '',
      vod_pic: pic.large || pic.normal || '',
      vod_remarks: remarks,
      vod_year: String(d.year || ''),
      vod_area: '',
      vod_actor: actors.join(' / '),
      vod_director: directors.join(' / '),
      vod_content: d.intro || '',
      type_name: genres.join(' / '),
      // 与 py 一致：只给豆瓣详情页地址，不编造播放地址
      vod_play_from: '豆瓣',
      vod_play_url: `详情$https://movie.douban.com/subject/${sid}/`,
    });
  }
  return { list };
}

async function play() {
  // 豆瓣源无可播片源，仅榜单/搜索
  return { parse: 0, url: '', message: '豆瓣源无可播片源，仅榜单/搜索' };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const page = pageOf(body.page);
  const wd = String(body.wd || '').trim();
  if (!wd) return { page, pagecount: page, limit: PAGE_SIZE, total: 0, list: [] };
  let d;
  try {
    d = await getJson(`${HOST}/rexxar/api/v2/search`, { q: wd, type: 'movie' });
  } catch {
    return { page, pagecount: page, limit: PAGE_SIZE, total: 0, list: [] };
  }
  const subjects = d?.subjects || {};
  const items = subjects.items || [];
  const vods = [];
  for (const it of items) {
    const t = it?.target || {};
    if (!t.id) continue;
    const rating = t.rating || {};
    const val = rating.value;
    let remarks = val != null ? String(val) : '';
    const sub = t.card_subtitle || '';
    if (sub) remarks = remarks ? remarks + ' | ' + sub : sub;
    vods.push({
      vod_id: String(t.id || ''),
      vod_name: t.title || '',
      vod_pic: t.cover_url || '',
      vod_remarks: remarks,
      vod_year: '',
      vod_area: '',
      vod_actor: '',
      vod_director: '',
      vod_content: '',
    });
  }
  return { page, pagecount: page, limit: PAGE_SIZE, total: vods.length, list: vods };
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
