// 各画面の描画。
import * as store from './store.js';
import { photoMap, photoGet } from './db.js';
import * as media from './media.js';
import { esc, toast, confirmAction, openForm, openPhoto, renderMap } from './ui.js';

const view = document.getElementById('view');

/* ---------------- 共通パーツ ---------------- */

function kindBadge(kind) {
  const k = store.STOP_KINDS[kind] || store.STOP_KINDS.waypoint;
  return `<span class="badge badge--${esc(kind)}">${k.icon} ${esc(k.label)}</span>`;
}

function stopSummary(stop) {
  const bits = [];
  if (stop.arriveAt) bits.push(`🕗 ${esc(stop.arriveAt)}`);
  if (stop.landmarks.length) bits.push(`📍 目印 ${stop.landmarks.length}`);
  if (stop.videoUrl) bits.push('🎥 動画');
  if (media.hasCoords(stop)) bits.push('👀 ストリートビュー');
  return bits.join(' ・ ');
}

function emptyBox(icon, title, body) {
  return `<div class="empty"><div class="empty__icon">${icon}</div>
    <p style="font-weight:700;margin:.3em 0">${esc(title)}</p>
    <p class="small">${body}</p></div>`;
}

function routePoints(route, opts = {}) {
  const points = [];
  route.stops.forEach((stop, i) => {
    if (media.hasCoords(stop)) {
      points.push({ lat: Number(stop.lat), lng: Number(stop.lng), label: i + 1, kind: 'stop', title: stop.name });
    }
    if (opts.marks) {
      for (const mark of stop.landmarks) {
        if (media.hasCoords(mark)) {
          points.push({
            lat: Number(mark.lat), lng: Number(mark.lng), label: '★', kind: 'mark',
            title: mark.title, memo: mark.memo,
          });
        }
      }
    }
  });
  return points;
}

/* ---------------- 入力ダイアログ定義 ---------------- */

const ROUTE_FIELDS = [
  { name: 'name', label: 'ルート名', type: 'text', required: true, placeholder: '例：午前 Aコース' },
  { name: 'driver', label: '担当者', type: 'text', placeholder: '例：担当：山田' },
  { name: 'startTime', label: '出発時刻', type: 'time' },
  { name: 'memo', label: 'ルート全体の注意事項', type: 'textarea', placeholder: '例：雨天時は車寄せに横づけ' },
];

const STOP_FIELDS = [
  { name: 'name', label: '地点名・利用者名', type: 'text', required: true, placeholder: '例：田中様' },
  {
    name: 'kind', label: '種別', type: 'select',
    options: Object.entries(store.STOP_KINDS).map(([value, v]) => ({ value, label: `${v.icon} ${v.label}` })),
  },
  { name: 'address', label: '住所', type: 'text', placeholder: '例：埼玉県川越市幸町2' },
  { name: 'geo', label: '位置（ストリートビュー・地図に使用）', type: 'geo', hint: '「住所から検索」または現地で「現在地から入力」' },
  { name: 'arriveAt', label: '到着の目安', type: 'time' },
  { name: 'notes', label: '送迎時の注意', type: 'textarea', placeholder: '例：玄関前が狭いので手前に停車' },
  { name: 'videoUrl', label: '走行動画の URL', type: 'url', hint: 'YouTube のリンク、または mp4 の直リンク', placeholder: 'https://youtu.be/…' },
  { name: 'embedUrl', label: '埋め込みストリートビュー', type: 'embed', hint: 'Google マップで共有 →「地図を埋め込む」の HTML を貼ると、APIキーなしでアプリ内に表示できます' },
];

const MARK_FIELDS = [
  { name: 'title', label: '目印', type: 'text', required: true, placeholder: '例：青い屋根の倉庫を左折' },
  { name: 'memo', label: '覚え方・注意', type: 'textarea', placeholder: '例：信号なし。細道なので通り過ぎに注意' },
  { name: 'photo', label: '写真', type: 'photo', hint: '現地で撮ると、次の職員がひと目で分かります' },
  { name: 'geo', label: '位置', type: 'geo', hint: '現地なら「現在地から入力」が確実です' },
  { name: 'videoUrl', label: '動画の URL', type: 'url', placeholder: 'https://youtu.be/…' },
  { name: 'embedUrl', label: '埋め込みストリートビュー', type: 'embed' },
];

async function editRouteDialog(route) {
  const values = route
    ? { name: route.name, driver: route.driver, startTime: route.startTime, memo: route.memo }
    : {};
  const result = await openForm({
    title: route ? 'ルートを編集' : 'ルートを追加', fields: ROUTE_FIELDS, values,
  });
  if (!result) return null;
  if (route) return store.updateRoute(route.id, result);
  return store.addRoute(result);
}

async function editStopDialog(routeId, stop) {
  const values = stop ? { ...stop } : { kind: 'pickup', heading: 0 };
  const result = await openForm({
    title: stop ? '地点を編集' : '地点を追加', fields: STOP_FIELDS, values,
  });
  if (!result) return null;
  if (stop) return store.updateStop(routeId, stop.id, result);
  return store.addStop(routeId, result);
}

async function editMarkDialog(routeId, stopId, mark, prefill = {}) {
  const values = mark
    ? { ...mark, photo: mark.photoId ? await photoGet(mark.photoId) : '' }
    : { heading: 0, ...prefill };
  const result = await openForm({
    title: mark ? '目印を編集' : '目印を追加', fields: MARK_FIELDS, values,
    submitLabel: mark ? '保存' : '記録する',
  });
  if (!result) return null;

  const fields = {
    title: result.title, memo: result.memo, lat: result.lat, lng: result.lng,
    heading: result.heading, videoUrl: result.videoUrl, embedUrl: result.embedUrl,
  };
  if (result.photoChanged) {
    fields.photoId = result.photo ? await store.savePhoto(result.photo) : '';
  }
  if (mark) return store.updateLandmark(routeId, stopId, mark.id, fields);
  return store.addLandmark(routeId, stopId, fields);
}

/* ---------------- ホーム（ルート一覧） ---------------- */

export async function renderHome() {
  const routes = store.routes();
  view.innerHTML = `
    <p class="muted small">職員に送迎ルートを伝えるためのアプリです。順路モードで 1 地点ずつ、ストリートビュー・動画・目印の写真を見ながら覚えられます。</p>
    <div class="section-title">送迎ルート</div>
    <div class="stack" id="routeList">
      ${routes.length ? routes.map(routeCard).join('') : emptyBox('🚐', 'ルートがまだありません', '「ルートを追加」から作成してください。')}
    </div>
    <div class="stack" style="margin-top:16px">
      <button class="btn btn--primary btn--block" data-act="add-route">＋ ルートを追加</button>
    </div>`;

  view.querySelector('[data-act="add-route"]').addEventListener('click', async () => {
    const route = await editRouteDialog(null);
    if (route) location.hash = `#/route/${route.id}`;
  });
}

function routeCard(route) {
  const stops = route.stops.length;
  const marks = route.stops.reduce((n, s) => n + s.landmarks.length, 0);
  return `
    <div class="card">
      <div class="row" style="align-items:flex-start">
        <div style="flex:1;min-width:0">
          <p class="card__title">${esc(route.name)}</p>
          <p class="card__meta">
            ${route.startTime ? `🕗 ${esc(route.startTime)} 出発 ・ ` : ''}地点 ${stops} ・ 目印 ${marks}
            ${route.driver ? ` ・ ${esc(route.driver)}` : ''}
          </p>
          ${route.memo ? `<p class="card__meta" style="margin-top:4px">📌 ${esc(route.memo)}</p>` : ''}
        </div>
      </div>
      <div class="row" style="margin-top:12px">
        <a class="btn btn--primary" style="flex:2" href="#/nav/${esc(route.id)}/0">▶ 順路を見る</a>
        <a class="btn" style="flex:1" href="#/route/${esc(route.id)}">編集</a>
      </div>
    </div>`;
}

/* ---------------- ルート詳細 ---------------- */

export async function renderRoute(routeId) {
  const route = store.getRoute(routeId);
  if (!route) { view.innerHTML = emptyBox('🤔', 'ルートが見つかりません', '<a href="#/">一覧に戻る</a>'); return; }

  view.innerHTML = `
    <div class="card">
      <div class="row">
        <div style="flex:1;min-width:0">
          <p class="card__title">${esc(route.name)}</p>
          <p class="card__meta">${route.startTime ? `🕗 ${esc(route.startTime)} 出発` : '出発時刻 未設定'}${route.driver ? ` ・ ${esc(route.driver)}` : ''}</p>
        </div>
        <button class="iconbtn no-print" data-act="edit-route" aria-label="ルートを編集">✏️</button>
      </div>
      ${route.memo ? `<p style="margin:10px 0 0;white-space:pre-wrap">📌 ${esc(route.memo)}</p>` : ''}
      <div class="row no-print" style="margin-top:12px">
        <a class="btn btn--primary" style="flex:1" href="#/nav/${esc(route.id)}/0">▶ 順路モードで見る</a>
      </div>
    </div>

    <div class="section-title">ルート全体の地図</div>
    <div class="mapbox" id="routeMap"></div>

    <div class="section-title">地点と目印（上から順に回ります）</div>
    <div class="card stoplist" id="stopList">
      ${route.stops.length
        ? route.stops.map((stop, i) => stopRow(route, stop, i)).join('')
        : emptyBox('📍', '地点がありません', '「地点を追加」で、お迎え先や施設を順番に登録します。')}
    </div>

    <div class="stack no-print" style="margin-top:14px">
      <button class="btn btn--primary btn--block" data-act="add-stop">＋ 地点を追加</button>
      <div class="row">
        <button class="btn" style="flex:1" data-act="print">🖨 印刷用に表示</button>
        <button class="btn" style="flex:1" data-act="copy-route">📋 複製</button>
        <button class="btn btn--danger" style="flex:1" data-act="delete-route">削除</button>
      </div>
    </div>`;

  renderMap(document.getElementById('routeMap'), routePoints(route, { marks: true }));

  view.querySelector('[data-act="edit-route"]').addEventListener('click', async () => {
    if (await editRouteDialog(route)) renderRoute(routeId);
  });
  view.querySelector('[data-act="add-stop"]').addEventListener('click', async () => {
    if (await editStopDialog(routeId, null)) renderRoute(routeId);
  });
  view.querySelector('[data-act="print"]').addEventListener('click', () => window.print());
  view.querySelector('[data-act="copy-route"]').addEventListener('click', async () => {
    const copy = await store.duplicateRoute(routeId);
    if (copy) { toast('ルートを複製しました'); location.hash = `#/route/${copy.id}`; }
  });
  view.querySelector('[data-act="delete-route"]').addEventListener('click', async () => {
    if (!confirmAction(`「${route.name}」を削除します。よろしいですか？`)) return;
    await store.deleteRoute(routeId);
    toast('ルートを削除しました');
    location.hash = '#/';
  });

  view.querySelectorAll('[data-stop]').forEach(row => {
    const stopId = row.dataset.stop;
    row.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.act;
        if (act === 'edit-stop') {
          const stop = store.getStop(routeId, stopId);
          if (await editStopDialog(routeId, stop)) renderRoute(routeId);
        } else if (act === 'up' || act === 'down') {
          await store.moveStop(routeId, stopId, act === 'up' ? -1 : 1);
          renderRoute(routeId);
        } else if (act === 'delete-stop') {
          const stop = store.getStop(routeId, stopId);
          if (!confirmAction(`「${stop.name}」を削除します。よろしいですか？`)) return;
          await store.deleteStop(routeId, stopId);
          renderRoute(routeId);
        }
      });
    });
  });
}

function stopRow(route, stop, index) {
  const summary = stopSummary(stop);
  return `
    <div class="stop" data-stop="${esc(stop.id)}">
      <div class="stop__num">${index + 1}</div>
      <div class="stop__body">
        <p class="stop__name">${esc(stop.name)} ${kindBadge(stop.kind)}</p>
        ${stop.address ? `<p class="stop__sub">${esc(stop.address)}</p>` : ''}
        ${summary ? `<p class="stop__sub">${summary}</p>` : ''}
        ${stop.notes ? `<p class="stop__sub" style="color:var(--accent)">⚠︎ ${esc(stop.notes)}</p>` : ''}
        ${stop.landmarks.length ? `<ul class="stop__sub" style="margin:6px 0 0;padding-left:1.1em">
          ${stop.landmarks.map(m => `<li>${esc(m.title)}</li>`).join('')}</ul>` : ''}
        <div class="row row--tight no-print" style="margin-top:8px">
          <a class="btn btn--sm" href="#/nav/${esc(route.id)}/${index}">▶ この地点を見る</a>
        </div>
      </div>
      <div class="stop__tools no-print">
        <button class="iconbtn" data-act="up" aria-label="上へ">↑</button>
        <button class="iconbtn" data-act="down" aria-label="下へ">↓</button>
        <button class="iconbtn" data-act="edit-stop" aria-label="編集">✏️</button>
        <button class="iconbtn" data-act="delete-stop" aria-label="削除">🗑</button>
      </div>
    </div>`;
}

/* ---------------- 順路モード ---------------- */

let navTab = 'marks';

export async function renderNav(routeId, index) {
  const route = store.getRoute(routeId);
  if (!route) { view.innerHTML = emptyBox('🤔', 'ルートが見つかりません', '<a href="#/">一覧に戻る</a>'); return; }
  if (!route.stops.length) {
    view.innerHTML = emptyBox('📍', 'まだ地点がありません', `<a href="#/route/${esc(routeId)}">ルートを編集して地点を追加</a>`);
    return;
  }

  const i = Math.min(Math.max(0, index), route.stops.length - 1);
  const stop = route.stops[i];
  const progress = Math.round(((i + 1) / route.stops.length) * 100);

  view.innerHTML = `
    <div class="navhead">
      <div style="flex:1;min-width:0">
        <p class="small muted" style="margin:0">${esc(route.name)}</p>
      </div>
      <span class="navhead__step">${i + 1} / ${route.stops.length}</span>
    </div>
    <div class="progress"><div class="progress__bar" style="width:${progress}%"></div></div>

    <div class="card">
      <div class="row">
        ${kindBadge(stop.kind)}
        ${stop.arriveAt ? `<span class="badge">🕗 ${esc(stop.arriveAt)} ごろ</span>` : ''}
        <span class="spacer"></span>
        <button class="iconbtn" data-act="edit-stop" aria-label="この地点を編集">✏️</button>
      </div>
      <h2 style="margin:8px 0 2px;font-size:1.45rem">${esc(stop.name)}</h2>
      ${stop.address ? `<p class="card__meta">${esc(stop.address)}</p>` : ''}
      ${stop.notes ? `<p style="margin:10px 0 0;padding:10px;border-radius:10px;background:var(--surface-2);white-space:pre-wrap">⚠︎ ${esc(stop.notes)}</p>` : ''}
      <div class="row" style="margin-top:12px">
        <a class="btn btn--accent" style="flex:1" href="${esc(media.navLink(stop))}" target="_blank" rel="noopener">🚗 ここまで案内</a>
        <a class="btn" style="flex:1" href="${esc(media.mapLink(stop))}" target="_blank" rel="noopener">🗺 地図で開く</a>
      </div>
    </div>

    <div class="segbar" role="tablist" style="margin-top:14px">
      <button role="tab" data-tab="marks" aria-selected="${navTab === 'marks'}">📍 目印 ${stop.landmarks.length}</button>
      <button role="tab" data-tab="street" aria-selected="${navTab === 'street'}">👀 ストリートビュー</button>
      <button role="tab" data-tab="video" aria-selected="${navTab === 'video'}">🎥 動画</button>
      <button role="tab" data-tab="map" aria-selected="${navTab === 'map'}">🗺 地図</button>
    </div>
    <div id="navPanel" style="margin-top:12px"></div>

    <div class="navbar-bottom">
      <button class="btn btn--big" data-act="prev"${i === 0 ? ' disabled' : ''}>‹ 前へ</button>
      ${i === route.stops.length - 1
        ? `<a class="btn btn--big btn--primary" href="#/route/${esc(routeId)}">✓ 完了</a>`
        : `<button class="btn btn--big btn--primary" data-act="next">次へ ›</button>`}
    </div>`;

  view.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      navTab = btn.dataset.tab;
      view.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b === btn)));
      paintNavPanel(route, stop, i);
    });
  });

  view.querySelector('[data-act="edit-stop"]').addEventListener('click', async () => {
    if (await editStopDialog(routeId, stop)) renderNav(routeId, i);
  });
  const prev = view.querySelector('[data-act="prev"]');
  if (prev) prev.addEventListener('click', () => { location.hash = `#/nav/${routeId}/${i - 1}`; });
  const next = view.querySelector('[data-act="next"]');
  if (next) next.addEventListener('click', () => { location.hash = `#/nav/${routeId}/${i + 1}`; });

  await paintNavPanel(route, stop, i);
}

async function paintNavPanel(route, stop, index) {
  const panel = document.getElementById('navPanel');
  if (!panel) return;
  if (navTab === 'marks') await paintMarks(panel, route, stop, index);
  else if (navTab === 'street') paintStreet(panel, route, stop, index);
  else if (navTab === 'video') paintVideo(panel, route, stop, index);
  else paintNavMap(panel, route, stop);
}

/* 目印タブ */
async function paintMarks(panel, route, stop, index) {
  const photos = await photoMap(stop.landmarks.map(m => m.photoId));
  panel.innerHTML = `
    <div class="marks">
      ${stop.landmarks.length
        ? stop.landmarks.map(m => markCard(m, photos[m.photoId])).join('')
        : emptyBox('📍', 'この地点の目印はまだありません', '走行中に見つけた曲がり角や看板を記録しておくと、次の職員が迷いません。')}
    </div>
    <button class="btn btn--accent btn--block" style="margin-top:12px" data-act="add-mark">＋ 目印を記録する</button>`;

  panel.querySelector('[data-act="add-mark"]').addEventListener('click', async () => {
    const prefill = { lat: stop.lat, lng: stop.lng, heading: stop.heading };
    if (await editMarkDialog(route.id, stop.id, null, prefill)) {
      toast('目印を記録しました');
      renderNav(route.id, index);
    }
  });

  panel.querySelectorAll('[data-mark]').forEach(card => {
    const markId = card.dataset.mark;
    card.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const mark = store.getLandmark(route.id, stop.id, markId);
        const act = btn.dataset.act;
        if (act === 'photo') {
          const dataUrl = mark.photoId ? await photoGet(mark.photoId) : '';
          if (dataUrl) openPhoto(dataUrl, mark.title);
        } else if (act === 'edit-mark') {
          if (await editMarkDialog(route.id, stop.id, mark)) renderNav(route.id, index);
        } else if (act === 'delete-mark') {
          if (!confirmAction(`目印「${mark.title}」を削除します。よろしいですか？`)) return;
          await store.deleteLandmark(route.id, stop.id, markId);
          renderNav(route.id, index);
        } else if (act === 'mark-up' || act === 'mark-down') {
          await store.moveLandmark(route.id, stop.id, markId, act === 'mark-up' ? -1 : 1);
          renderNav(route.id, index);
        }
      });
    });
  });
}

function markCard(mark, photoUrl) {
  const sv = media.streetViewLink(mark);
  const video = media.resolveVideo(mark.videoUrl);
  return `
    <div class="mark" data-mark="${esc(mark.id)}">
      ${photoUrl
        ? `<img class="mark__thumb" src="${esc(photoUrl)}" alt="${esc(mark.title)}の写真" data-act="photo">`
        : `<button class="mark__thumb" type="button" data-act="edit-mark" aria-label="写真を追加">📷</button>`}
      <div style="min-width:0">
        <p class="mark__title">${esc(mark.title)}</p>
        ${mark.memo ? `<p class="mark__memo small">${esc(mark.memo)}</p>` : ''}
        ${mark.embedUrl ? `<div class="media" style="margin-bottom:8px"><iframe src="${esc(mark.embedUrl)}" loading="lazy" allowfullscreen referrerpolicy="no-referrer-when-downgrade" title="${esc(mark.title)}の周辺"></iframe></div>` : ''}
        <div class="row row--tight no-print">
          ${sv ? `<a class="btn btn--sm" href="${esc(sv)}" target="_blank" rel="noopener">👀 ストリートビュー</a>` : ''}
          ${video ? `<a class="btn btn--sm" href="${esc(video.src)}" target="_blank" rel="noopener">🎥 動画</a>` : ''}
          <button class="iconbtn" data-act="mark-up" aria-label="上へ">↑</button>
          <button class="iconbtn" data-act="mark-down" aria-label="下へ">↓</button>
          <button class="iconbtn" data-act="edit-mark" aria-label="編集">✏️</button>
          <button class="iconbtn" data-act="delete-mark" aria-label="削除">🗑</button>
        </div>
      </div>
    </div>`;
}

/* ストリートビュータブ */
function paintStreet(panel, route, stop, index) {
  const apiKey = store.settings().mapsApiKey;
  const embed = stop.embedUrl || media.streetViewEmbed(stop, apiKey);
  const link = media.streetViewLink(stop);

  panel.innerHTML = `
    <div class="media">
      ${embed
        ? `<iframe src="${esc(embed)}" loading="lazy" allowfullscreen referrerpolicy="no-referrer-when-downgrade" title="${esc(stop.name)}のストリートビュー"></iframe>`
        : `<div class="media--empty">
             <div>
               <p style="font-size:1.8rem;margin:0">👀</p>
               <p style="margin:.4em 0">アプリ内に表示するには、設定で Google Maps の APIキーを登録するか、<br>地点の編集で「埋め込みストリートビュー」を貼り付けてください。</p>
               ${link ? '<p class="small">下のボタンからは、そのままストリートビューを開けます。</p>' : '<p class="small">この地点にはまだ位置（緯度経度）が登録されていません。</p>'}
             </div>
           </div>`}
    </div>
    <div class="row" style="margin-top:10px">
      ${link ? `<a class="btn btn--primary" style="flex:1" href="${esc(link)}" target="_blank" rel="noopener">👀 ストリートビューを開く</a>` : ''}
      <button class="btn" data-act="turn-left" aria-label="左に回す">↺ 左</button>
      <button class="btn" data-act="turn-right" aria-label="右に回す">右 ↻</button>
    </div>
    <p class="small muted" style="margin-top:8px">向き：${Number(stop.heading) || 0}°（0=北 / 90=東 / 180=南 / 270=西）。ボタンで 45°ずつ回して、実際に見える景色に合わせられます。</p>`;

  panel.querySelectorAll('[data-act]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const delta = btn.dataset.act === 'turn-left' ? -45 : 45;
      const heading = (((Number(stop.heading) || 0) + delta) % 360 + 360) % 360;
      await store.updateStop(route.id, stop.id, { heading });
      renderNav(route.id, index);
    });
  });
}

/* 動画タブ */
function paintVideo(panel, route, stop, index) {
  const video = media.resolveVideo(stop.videoUrl);
  let inner;
  if (!video) {
    inner = `<div class="media--empty"><div>
        <p style="font-size:1.8rem;margin:0">🎥</p>
        <p style="margin:.4em 0">走行動画がまだ登録されていません。</p>
        <p class="small">スマホで撮った動画を YouTube（限定公開）にアップして、そのリンクを登録すると、道順をそのまま再現できます。</p>
      </div></div>`;
  } else if (video.kind === 'youtube') {
    inner = `<iframe src="${esc(video.src)}" loading="lazy" allowfullscreen
      allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" title="${esc(stop.name)}への走行動画"></iframe>`;
  } else if (video.kind === 'file') {
    inner = `<video src="${esc(video.src)}" controls playsinline preload="metadata"></video>`;
  } else {
    inner = `<div class="media--empty"><div>
        <p style="font-size:1.8rem;margin:0">🎥</p>
        <p style="margin:.4em 0">この動画はアプリ内で再生できない形式です。</p>
        <a class="btn btn--sm" href="${esc(video.src)}" target="_blank" rel="noopener">別のタブで開く</a>
      </div></div>`;
  }

  panel.innerHTML = `
    <div class="media">${inner}</div>
    <button class="btn btn--block" style="margin-top:10px" data-act="edit-video">🎥 動画の URL を設定する</button>`;

  panel.querySelector('[data-act="edit-video"]').addEventListener('click', async () => {
    const result = await openForm({
      title: '走行動画',
      fields: [{
        name: 'videoUrl', label: '動画の URL', type: 'url',
        hint: 'YouTube のリンク、または mp4 の直リンク。空にすると削除します。',
        placeholder: 'https://youtu.be/…',
      }],
      values: { videoUrl: stop.videoUrl },
    });
    if (!result) return;
    await store.updateStop(route.id, stop.id, { videoUrl: result.videoUrl });
    renderNav(route.id, index);
  });
}

/* 地図タブ */
function paintNavMap(panel, route, stop) {
  panel.innerHTML = '<div class="mapbox mapbox--tall" id="navMap"></div>';
  const points = routePoints(route, { marks: true });
  renderMap(document.getElementById('navMap'), points, {
    focus: media.hasCoords(stop) ? { lat: Number(stop.lat), lng: Number(stop.lng) } : null,
    zoom: 17,
  });
}

/* ---------------- 目印を記録 ---------------- */

export async function renderRecord() {
  const routes = store.routes();
  if (!routes.length) {
    view.innerHTML = emptyBox('🚐', 'まずはルートを作成してください', '<a href="#/">ルート一覧へ</a>');
    return;
  }

  const settings = store.settings();
  const routeId = routes.some(r => r.id === settings.lastRouteId) ? settings.lastRouteId : routes[0].id;
  const route = store.getRoute(routeId);
  const stops = route.stops;
  const stopId = stops.some(s => s.id === settings.lastStopId) ? settings.lastStopId : (stops[0] && stops[0].id);

  view.innerHTML = `
    <p class="muted small">走行しながら「ここが分かりにくい」という場所を、その場で写真とメモに残せます。記録した目印は、選んだ地点の順路画面にそのまま並びます。</p>

    <div class="card stack">
      <div class="field" style="margin:0">
        <label for="recRoute">ルート</label>
        <select id="recRoute">
          ${routes.map(r => `<option value="${esc(r.id)}"${r.id === routeId ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field" style="margin:0">
        <label for="recStop">どの地点へ向かう途中ですか</label>
        <select id="recStop"${stops.length ? '' : ' disabled'}>
          ${stops.length
            ? stops.map((s, i) => `<option value="${esc(s.id)}"${s.id === stopId ? ' selected' : ''}>${i + 1}. ${esc(s.name)}</option>`).join('')
            : '<option>地点がありません</option>'}
        </select>
        <span class="hint">目印は「その地点に着くまでの道しるべ」として保存されます。</span>
      </div>
      <button class="btn btn--accent btn--big btn--block" id="recBtn"${stops.length ? '' : ' disabled'}>
        📍 現在地で目印を記録する
      </button>
      <p class="small muted" id="recStatus" style="margin:0"></p>
    </div>

    <div class="section-title">この地点に記録済みの目印</div>
    <div id="recList" class="marks"></div>`;

  const routeSel = document.getElementById('recRoute');
  const stopSel = document.getElementById('recStop');
  const status = document.getElementById('recStatus');

  routeSel.addEventListener('change', async () => {
    await store.updateSettings({ lastRouteId: routeSel.value, lastStopId: '' });
    renderRecord();
  });
  stopSel.addEventListener('change', async () => {
    await store.updateSettings({ lastStopId: stopSel.value });
    paintRecordList(routeSel.value, stopSel.value);
  });

  document.getElementById('recBtn').addEventListener('click', async () => {
    const btn = document.getElementById('recBtn');
    btn.disabled = true;
    status.textContent = '現在地を取得しています…';
    let prefill = {};
    try {
      const pos = await media.currentPosition();
      prefill = { lat: pos.lat, lng: pos.lng, heading: pos.heading ?? 0 };
      status.textContent = `現在地を取得しました（誤差およそ ${pos.accuracy}m）`;
    } catch (err) {
      status.textContent = `${err.message}。位置は後から入力できます。`;
    } finally {
      btn.disabled = false;
    }
    const mark = await editMarkDialog(routeSel.value, stopSel.value, null, prefill);
    if (mark) {
      await store.updateSettings({ lastRouteId: routeSel.value, lastStopId: stopSel.value });
      toast('目印を記録しました');
      paintRecordList(routeSel.value, stopSel.value);
    }
  });

  if (stopId) paintRecordList(routeId, stopId);
}

async function paintRecordList(routeId, stopId) {
  const list = document.getElementById('recList');
  if (!list) return;
  const stop = store.getStop(routeId, stopId);
  if (!stop) { list.innerHTML = ''; return; }
  const photos = await photoMap(stop.landmarks.map(m => m.photoId));
  list.innerHTML = stop.landmarks.length
    ? stop.landmarks.map(m => markCard(m, photos[m.photoId])).join('')
    : emptyBox('📍', 'まだありません', '上のボタンから記録してください。');

  list.querySelectorAll('[data-mark]').forEach(card => {
    const markId = card.dataset.mark;
    card.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const mark = store.getLandmark(routeId, stopId, markId);
        const act = btn.dataset.act;
        if (act === 'photo') {
          const dataUrl = mark.photoId ? await photoGet(mark.photoId) : '';
          if (dataUrl) openPhoto(dataUrl, mark.title);
        } else if (act === 'edit-mark') {
          if (await editMarkDialog(routeId, stopId, mark)) paintRecordList(routeId, stopId);
        } else if (act === 'delete-mark') {
          if (!confirmAction(`目印「${mark.title}」を削除します。よろしいですか？`)) return;
          await store.deleteLandmark(routeId, stopId, markId);
          paintRecordList(routeId, stopId);
        } else if (act === 'mark-up' || act === 'mark-down') {
          await store.moveLandmark(routeId, stopId, markId, act === 'mark-up' ? -1 : 1);
          paintRecordList(routeId, stopId);
        }
      });
    });
  });
}

/* ---------------- 設定 ---------------- */

export async function renderSettings() {
  const settings = store.settings();
  view.innerHTML = `
    <div class="section-title">ストリートビューをアプリ内に表示する</div>
    <div class="card">
      <p class="small muted" style="margin-top:0">
        Google Maps Platform の APIキー（Maps Embed API を有効化）を登録すると、順路モードの中にストリートビューが直接表示されます。
        登録しなくても「ストリートビューを開く」ボタンからは利用できます。キーはこの端末の中だけに保存されます。
      </p>
      <div class="field">
        <label for="apiKey">Google Maps APIキー</label>
        <input id="apiKey" type="password" value="${esc(settings.mapsApiKey || '')}" placeholder="AIza…" autocomplete="off">
        <span class="hint">共有端末では、キーの登録は施設の管理者に確認してください。</span>
      </div>
      <button class="btn btn--primary btn--block" data-act="save-key">保存する</button>
    </div>

    <div class="section-title">ほかの職員と共有する</div>
    <div class="card stack">
      <p class="small muted" style="margin:0">
        ルート・目印・写真をまとめて 1 つのファイルに書き出せます。受け取った職員が「読み込む」と、同じ順路がそのまま再現されます。
      </p>
      <button class="btn btn--block" data-act="export">⬇️ ルートを書き出す（JSON）</button>
      <label class="btn btn--block" style="cursor:pointer">
        ⬆️ ルートを読み込む（追加）
        <input type="file" accept="application/json,.json" hidden data-act="import-merge">
      </label>
      <label class="btn btn--block" style="cursor:pointer">
        ♻️ 読み込んで全て置き換える
        <input type="file" accept="application/json,.json" hidden data-act="import-replace">
      </label>
    </div>

    <div class="section-title">データ</div>
    <div class="card stack">
      <p class="small muted" style="margin:0">データはこの端末（ブラウザ）の中に保存されます。端末を変える前に必ず書き出してください。</p>
      <button class="btn btn--danger btn--block" data-act="reset">サンプルデータに戻す（全消去）</button>
    </div>

    <p class="small muted center" style="margin-top:20px">
      地図：© OpenStreetMap contributors<br>ストリートビュー・経路案内：Google マップ
    </p>`;

  view.querySelector('[data-act="save-key"]').addEventListener('click', async () => {
    await store.updateSettings({ mapsApiKey: document.getElementById('apiKey').value.trim() });
    toast('保存しました');
  });

  view.querySelector('[data-act="export"]').addEventListener('click', async () => {
    const bundle = await store.exportBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `送迎ルート_${stamp}.json`;

    const file = new File([blob], filename, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: '送迎ルート' });
        return;
      } catch { /* 共有をやめた場合はダウンロードにフォールバック */ }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('書き出しました');
  });

  view.querySelectorAll('[data-act^="import-"]').forEach(input => {
    const mode = input.dataset.act === 'import-replace' ? 'replace' : 'merge';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      if (mode === 'replace' && !confirmAction('今あるルートを全て消して置き換えます。よろしいですか？')) return;
      try {
        const bundle = JSON.parse(await file.text());
        const count = await store.importBundle(bundle, mode);
        toast(`${count} 件のルートを読み込みました`);
        location.hash = '#/';
      } catch (err) {
        toast(`読み込めませんでした：${err.message}`);
      }
    });
  });

  view.querySelector('[data-act="reset"]').addEventListener('click', async () => {
    if (!confirmAction('登録したルート・目印・写真を全て削除して、サンプルデータに戻します。よろしいですか？')) return;
    await store.resetToSample();
    toast('サンプルデータに戻しました');
    location.hash = '#/';
  });
}
