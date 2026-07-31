// アプリのデータ管理（ルート・地点・目印の CRUD、書き出し／読み込み）。
import { kvGet, kvSet, photoGet, photoPut, photoDel, photoKeys } from './db.js';

export const DATA_VERSION = 1;

export const STOP_KINDS = {
  facility: { label: '施設', icon: '🏢' },
  pickup: { label: 'お迎え', icon: '🙋' },
  dropoff: { label: 'お送り', icon: '🏠' },
  waypoint: { label: '経由地', icon: '↩︎' },
};

export const state = { data: null };

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function emptyData() {
  return { version: DATA_VERSION, routes: [], settings: { mapsApiKey: '' } };
}

export async function load() {
  const saved = await kvGet('data');
  if (saved && Array.isArray(saved.routes)) {
    state.data = { ...emptyData(), ...saved, settings: { ...emptyData().settings, ...saved.settings } };
  } else {
    state.data = sampleData();
    await save();
  }
  return state.data;
}

export async function save() {
  state.data.updatedAt = new Date().toISOString();
  await kvSet('data', JSON.parse(JSON.stringify(state.data)));
}

/* ---------------- ルート ---------------- */

export function routes() {
  return state.data.routes;
}

export function getRoute(routeId) {
  return state.data.routes.find(r => r.id === routeId) || null;
}

export async function addRoute(fields = {}) {
  const route = {
    id: uid('route'),
    name: fields.name || '新しいルート',
    driver: fields.driver || '',
    startTime: fields.startTime || '',
    memo: fields.memo || '',
    stops: [],
    createdAt: new Date().toISOString(),
  };
  state.data.routes.push(route);
  await save();
  return route;
}

export async function updateRoute(routeId, fields) {
  const route = getRoute(routeId);
  if (!route) return null;
  Object.assign(route, fields);
  await save();
  return route;
}

export async function deleteRoute(routeId) {
  const route = getRoute(routeId);
  if (!route) return;
  for (const stop of route.stops) {
    for (const mark of stop.landmarks) {
      if (mark.photoId) await photoDel(mark.photoId);
    }
  }
  state.data.routes = state.data.routes.filter(r => r.id !== routeId);
  await save();
}

export async function duplicateRoute(routeId) {
  const route = getRoute(routeId);
  if (!route) return null;
  const copy = JSON.parse(JSON.stringify(route));
  copy.id = uid('route');
  copy.name = `${route.name} のコピー`;
  copy.isSample = false;
  copy.createdAt = new Date().toISOString();
  for (const stop of copy.stops) {
    stop.id = uid('stop');
    for (const mark of stop.landmarks) {
      mark.id = uid('mark');
      if (mark.photoId) {
        const dataUrl = await photoGet(mark.photoId);
        if (dataUrl) {
          const newId = uid('photo');
          await photoPut(newId, dataUrl);
          mark.photoId = newId;
        } else {
          mark.photoId = '';
        }
      }
    }
  }
  state.data.routes.push(copy);
  await save();
  return copy;
}

/* ---------------- 地点 ---------------- */

export function getStop(routeId, stopId) {
  const route = getRoute(routeId);
  if (!route) return null;
  return route.stops.find(s => s.id === stopId) || null;
}

export function newStop(fields = {}) {
  return {
    id: uid('stop'),
    name: fields.name || '',
    kind: fields.kind || 'pickup',
    address: fields.address || '',
    lat: fields.lat ?? null,
    lng: fields.lng ?? null,
    heading: fields.heading ?? 0,
    arriveAt: fields.arriveAt || '',
    notes: fields.notes || '',
    videoUrl: fields.videoUrl || '',
    embedUrl: fields.embedUrl || '',
    landmarks: [],
  };
}

export async function addStop(routeId, fields) {
  const route = getRoute(routeId);
  if (!route) return null;
  const stop = newStop(fields);
  route.stops.push(stop);
  await save();
  return stop;
}

export async function updateStop(routeId, stopId, fields) {
  const stop = getStop(routeId, stopId);
  if (!stop) return null;
  Object.assign(stop, fields);
  await save();
  return stop;
}

export async function deleteStop(routeId, stopId) {
  const route = getRoute(routeId);
  if (!route) return;
  const stop = route.stops.find(s => s.id === stopId);
  if (stop) {
    for (const mark of stop.landmarks) {
      if (mark.photoId) await photoDel(mark.photoId);
    }
  }
  route.stops = route.stops.filter(s => s.id !== stopId);
  await save();
}

export async function moveStop(routeId, stopId, delta) {
  const route = getRoute(routeId);
  if (!route) return;
  const from = route.stops.findIndex(s => s.id === stopId);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= route.stops.length) return;
  const [stop] = route.stops.splice(from, 1);
  route.stops.splice(to, 0, stop);
  await save();
}

/* ---------------- 目印 ---------------- */

export async function addLandmark(routeId, stopId, fields = {}) {
  const stop = getStop(routeId, stopId);
  if (!stop) return null;
  const mark = {
    id: uid('mark'),
    title: fields.title || '目印',
    memo: fields.memo || '',
    lat: fields.lat ?? null,
    lng: fields.lng ?? null,
    heading: fields.heading ?? 0,
    photoId: fields.photoId || '',
    videoUrl: fields.videoUrl || '',
    embedUrl: fields.embedUrl || '',
    createdAt: new Date().toISOString(),
  };
  stop.landmarks.push(mark);
  await save();
  return mark;
}

export function getLandmark(routeId, stopId, markId) {
  const stop = getStop(routeId, stopId);
  if (!stop) return null;
  return stop.landmarks.find(m => m.id === markId) || null;
}

export async function updateLandmark(routeId, stopId, markId, fields) {
  const mark = getLandmark(routeId, stopId, markId);
  if (!mark) return null;
  Object.assign(mark, fields);
  await save();
  return mark;
}

export async function deleteLandmark(routeId, stopId, markId) {
  const stop = getStop(routeId, stopId);
  if (!stop) return;
  const mark = stop.landmarks.find(m => m.id === markId);
  if (mark && mark.photoId) await photoDel(mark.photoId);
  stop.landmarks = stop.landmarks.filter(m => m.id !== markId);
  await save();
}

export async function moveLandmark(routeId, stopId, markId, delta) {
  const stop = getStop(routeId, stopId);
  if (!stop) return;
  const from = stop.landmarks.findIndex(m => m.id === markId);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= stop.landmarks.length) return;
  const [mark] = stop.landmarks.splice(from, 1);
  stop.landmarks.splice(to, 0, mark);
  await save();
}

export async function savePhoto(dataUrl) {
  const id = uid('photo');
  await photoPut(id, dataUrl);
  return id;
}

/* ---------------- 設定 ---------------- */

export function settings() {
  return state.data.settings;
}

export async function updateSettings(fields) {
  Object.assign(state.data.settings, fields);
  await save();
}

/* ---------------- 書き出し／読み込み ---------------- */

/** 写真を埋め込んだ 1 ファイルの JSON を作る（他の職員への共有用）。 */
export async function exportBundle() {
  const bundle = JSON.parse(JSON.stringify(state.data));
  bundle.exportedAt = new Date().toISOString();
  for (const route of bundle.routes) {
    for (const stop of route.stops) {
      for (const mark of stop.landmarks) {
        if (mark.photoId) {
          const dataUrl = await photoGet(mark.photoId);
          if (dataUrl) mark.photo = dataUrl;
        }
      }
    }
  }
  return bundle;
}

/**
 * JSON を取り込む。
 * mode = 'merge' なら既存ルートに追加、'replace' なら全て置き換える。
 */
export async function importBundle(bundle, mode = 'merge') {
  if (!bundle || !Array.isArray(bundle.routes)) throw new Error('ルートデータの形式が違います');

  const incoming = [];
  for (const route of bundle.routes) {
    const copy = JSON.parse(JSON.stringify(route));
    copy.id = uid('route');
    copy.stops = Array.isArray(copy.stops) ? copy.stops : [];
    for (const stop of copy.stops) {
      stop.id = uid('stop');
      stop.landmarks = Array.isArray(stop.landmarks) ? stop.landmarks : [];
      for (const mark of stop.landmarks) {
        mark.id = uid('mark');
        if (mark.photo) {
          mark.photoId = await savePhoto(mark.photo);
          delete mark.photo;
        } else {
          mark.photoId = '';
        }
      }
    }
    incoming.push(copy);
  }

  if (mode === 'replace') {
    const keep = new Set();
    for (const route of incoming) {
      for (const stop of route.stops) {
        for (const mark of stop.landmarks) if (mark.photoId) keep.add(mark.photoId);
      }
    }
    for (const key of await photoKeys()) {
      if (!keep.has(key)) await photoDel(key);
    }
    state.data.routes = incoming;
  } else {
    state.data.routes = state.data.routes.concat(incoming);
  }

  if (bundle.settings && bundle.settings.mapsApiKey && !state.data.settings.mapsApiKey) {
    state.data.settings.mapsApiKey = bundle.settings.mapsApiKey;
  }
  await save();
  return incoming.length;
}

/* ---------------- サンプル ---------------- */

export function sampleData() {
  const data = emptyData();
  data.routes.push({
    id: uid('route'),
    name: '【サンプル】午前 Aコース',
    driver: '担当：山田',
    startTime: '08:30',
    memo: '雨天時は正面玄関ではなく、車寄せに横づけしてください。',
    isSample: true,
    createdAt: new Date().toISOString(),
    stops: [
      {
        id: uid('stop'), kind: 'facility', name: 'デイサービスセンター（出発）',
        address: '埼玉県川越市元町1丁目', lat: 35.9251, lng: 139.4858, heading: 90,
        arriveAt: '08:30', notes: '出発前に車いす・乗降ステップの積み込みを確認。',
        videoUrl: '', embedUrl: '', landmarks: [],
      },
      {
        id: uid('stop'), kind: 'pickup', name: '田中様',
        address: '埼玉県川越市幸町2', lat: 35.9268, lng: 139.4832, heading: 210,
        arriveAt: '08:45', notes: '玄関前が狭いため、少し手前の広い場所に停車してお迎えに行く。',
        videoUrl: '', embedUrl: '',
        landmarks: [
          {
            id: uid('mark'), title: '青い屋根の倉庫を左折', memo: '交差点に信号はありません。倉庫の手前が細道なので通り過ぎに注意。',
            lat: 35.9264, lng: 139.4841, heading: 200, photoId: '', videoUrl: '', embedUrl: '',
            createdAt: new Date().toISOString(),
          },
          {
            id: uid('mark'), title: '赤い自販機のある角が停車位置', memo: '自販機の正面には停めない。1台分先の白線内へ。',
            lat: 35.9267, lng: 139.4834, heading: 180, photoId: '', videoUrl: '', embedUrl: '',
            createdAt: new Date().toISOString(),
          },
        ],
      },
      {
        id: uid('stop'), kind: 'pickup', name: '佐藤様',
        address: '埼玉県川越市松江町1', lat: 35.9223, lng: 139.4869, heading: 20,
        arriveAt: '09:00', notes: 'ご家族が同行される日があります。歩行器を後部に積みます。',
        videoUrl: '', embedUrl: '',
        landmarks: [
          {
            id: uid('mark'), title: '一方通行の入口', memo: '手前の細い道は一方通行。必ず大通り側から回り込むこと。',
            lat: 35.9231, lng: 139.4861, heading: 40, photoId: '', videoUrl: '', embedUrl: '',
            createdAt: new Date().toISOString(),
          },
        ],
      },
      {
        id: uid('stop'), kind: 'facility', name: 'デイサービスセンター（到着）',
        address: '埼玉県川越市元町1丁目', lat: 35.9251, lng: 139.4858, heading: 270,
        arriveAt: '09:20', notes: '到着したら送迎記録に時刻を記入。',
        videoUrl: '', embedUrl: '', landmarks: [],
      },
    ],
  });
  return data;
}

export async function resetToSample() {
  for (const key of await photoKeys()) await photoDel(key);
  state.data = sampleData();
  await save();
}
