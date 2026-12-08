// 水果 (小苹果影视) — Local JS spider (CatPaw)
// py 源码: http://47.96.82.41:5188/svip/py/小苹果影视.py (140 行)
// 注意:
//  1. 原 tvbox key 是中文 "小苹果PY", 已规范化为 xiaopingguo, 显示名改为 "水果"。
//  2. py 实际走的是自定义 v2/v3 安卓接口 (api.php/v2.vod/androidtypes 等),
//     并非标准 MacCMS provide/vod 接口; 本文件严格照 py 的接口地址和参数写。
//  3. py playerContent 里写死的 token2/token 等鉴权原文按任务要求不收入本文件;
//     播放只按 py 的地址规则拼 m3u8 直链 (http://c.xpgtv.net/m3u8/{id}.m3u8),
//     header 仅留 User-Agent。若真实播放需鉴权, 需另行确认, 见汇报。
// 播放: 直链 parse:0; 提取失败返回空 url + message, 绝不伪造 parse:1。
import axios from 'axios';

const KEY = 'xiaopingguo';
const NAME = '水果';
const HOST = 'http://c.xpgtv.net';
const UA = 'okhttp/3.12.11';
const HEADERS = { 'User-Agent': UA };

function bodyOf(req) { return req?.body || {}; }
function pageOf(v) { const p = Number.parseInt(v, 10); return Number.isFinite(p) && p > 0 ? p : 1; }
function extendOf(req) { const b = bodyOf(req); return b.filters || b.extend || b.ext || b.filter || {}; }

async function fetchJson(url, params) {
  try {
    const res = await axios.get(url, { headers: HEADERS, params, timeout: 15000 });
    return res.data || {};
  } catch {
    return {};
  }
}

// 对应 py getlist
function getList(data) {
  const videos = [];
  for (const vod of Array.isArray(data) ? data : []) {
    const r = vod.updateInfo ? `更新至${vod.updateInfo}` : '';
    videos.push({
      vod_id: String(vod.id ?? ''),
      vod_name: vod.name || '',
      vod_pic: vod.pic || '',
      vod_remarks: r || vod.score || '',
    });
  }
  return videos.filter((v) => v.vod_id && v.vod_name);
}

async function init() { return {}; }

async function home() {
  const data = await fetchJson(`${HOST}/api.php/v2.vod/androidtypes`);
  const dy = { classes: '类型', areas: '地区', years: '年份', sortby: '排序' };
  const demos = ['时间', '人气', '评分'];
  const filters = {};
  const classes = [];
  for (const item of Array.isArray(data.data) ? data.data : []) {
    classes.push({ type_name: item.type_name, type_id: String(item.type_id) });
    let hasNonEmpty = false;
    for (const key of Object.keys(dy)) {
      if (key in item && Array.isArray(item[key]) && item[key].length > 1) { hasNonEmpty = true; break; }
    }
    if (!hasNonEmpty) continue;
    filters[String(item.type_id)] = [];
    for (const dkey of Object.keys(item)) {
      if (!(dkey in dy)) continue;
      const values = item[dkey];
      if (!Array.isArray(values) || values.length <= 1) continue;
      const valueArray = values
        .map((value, idx) => ({
          n: dkey === 'sortby' ? (demos[idx] || String(value).trim()) : String(value).trim(),
          v: String(value).trim(),
        }))
        .filter((v) => v.v !== '');
      filters[String(item.type_id)].push({ key: dkey, name: dy[dkey], value: valueArray });
    }
  }
  return { class: classes, filters };
}

async function homeVod() {
  const rsp = await fetchJson(`${HOST}/api.php/v2.main/androidhome`);
  const videos = [];
  const groups = rsp?.data?.list;
  if (Array.isArray(groups)) {
    for (const g of groups) videos.push(...getList(g.list));
  }
  return { list: videos };
}

async function category(reqIn) {
  const body = bodyOf(reqIn);
  const tid = String(body.id || body.tid || '');
  const pg = pageOf(body.page ?? body.pg);
  const ext = extendOf(reqIn);
  // py 原样: extend 键名就是 areaes/yeares (py 里的拼写), sortby/classes
  const params = {
    page: pg,
    type: tid,
    area: ext.areaes || '',
    year: ext.yeares || '',
    sortby: ext.sortby || '',
    class: ext.classes || '',
  };
  for (const k of Object.keys(params)) if (!params[k]) delete params[k];
  const rsp = await fetchJson(`${HOST}/api.php/v2.vod/androidfilter10086`, params);
  const list = getList(rsp.data);
  // py 原样: pagecount 9999, limit 90, total 999999
  return { page: pg, pagecount: 9999, limit: 90, total: 999999, list };
}

async function detail(reqIn) {
  const ids = Array.isArray(bodyOf(reqIn).id) ? bodyOf(reqIn).id : [bodyOf(reqIn).id];
  const list = [];
  for (const rawId of ids.filter(Boolean)) {
    const rsp = await fetchJson(`${HOST}/api.php/v3.vod/androiddetail2?vod_id=${encodeURIComponent(String(rawId))}`);
    const v = rsp.data || {};
    if (!v || typeof v !== 'object') continue;
    // py 原文只返回下面这些字段 (无 vod_id/vod_name/vod_pic); 这里从同一响应补上 id/名/图,
    // 否则客户端无法展示详情, 补的三个值均取自同一接口返回, 未编造。
    list.push({
      vod_id: String(rawId),
      vod_name: v.name || '',
      vod_pic: v.pic || '',
      vod_year: v.year || '',
      vod_area: v.area || '',
      vod_lang: v.lang || '',
      type_name: v.className || '',
      vod_actor: v.actor || '',
      vod_director: v.director || '',
      vod_content: v.content || '',
      vod_play_from: '小苹果',
      vod_play_url: (Array.isArray(v.urls) ? v.urls : [])
        .map((i) => `${i.key || ''}$${i.url || ''}`)
        .filter((s) => s !== '$')
        .join('#'),
    });
  }
  return { list };
}

async function play(reqIn) {
  let id = String(bodyOf(reqIn).id || '').trim();
  if (!id) return { parse: 0, url: '', message: '缺少播放 id' };
  // py 原样: 不含 http 则拼 http://c.xpgtv.net/m3u8/{id}.m3u8
  if (!id.includes('http')) id = `${HOST}/m3u8/${id}.m3u8`;
  return { parse: 0, url: id, header: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/117.0.0.0 Safari/537.36' } };
}

async function search(reqIn) {
  const body = bodyOf(reqIn);
  const pg = pageOf(body.page ?? body.pg);
  const wd = String(body.wd || '').trim();
  if (!wd) return { page: pg, pagecount: pg, limit: 0, total: 0, list: [] };
  const rsp = await fetchJson(`${HOST}/api.php/v2.vod/androidsearch10086?page=${pg}&wd=${encodeURIComponent(wd)}`);
  const list = getList(rsp.data);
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
