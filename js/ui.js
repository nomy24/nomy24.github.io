// 画面部品：トースト、入力ダイアログ、写真ビューア、地図。
import { compressImage, geocode, currentPosition, normalizeEmbedUrl } from './media.js';

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

let toastTimer = null;
export function toast(message, ms = 2600) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

export function confirmAction(message) {
  return window.confirm(message);
}

/* ---------------- 写真ビューア ---------------- */

export function openPhoto(dataUrl, caption = '') {
  const dlg = document.createElement('dialog');
  dlg.innerHTML = `
    <div class="dlg__head">${esc(caption || '写真')}<span class="spacer"></span></div>
    <div class="dlg__body" style="padding:0">
      <img src="${esc(dataUrl)}" alt="${esc(caption)}" style="width:100%;display:block">
    </div>
    <div class="dlg__foot"><button class="btn" value="close">閉じる</button></div>`;
  document.body.appendChild(dlg);
  dlg.querySelector('button').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
}

/* ---------------- 入力ダイアログ ---------------- */

function fieldHtml(field, values) {
  const value = values[field.name] ?? '';
  const hint = field.hint ? `<span class="hint">${esc(field.hint)}</span>` : '';
  const id = `f_${field.name}`;

  switch (field.type) {
    case 'textarea':
      return `<div class="field">
        <label for="${id}">${esc(field.label)}</label>
        ${hint}
        <textarea id="${id}" name="${field.name}" placeholder="${esc(field.placeholder || '')}">${esc(value)}</textarea>
      </div>`;

    case 'select':
      return `<div class="field">
        <label for="${id}">${esc(field.label)}</label>
        ${hint}
        <select id="${id}" name="${field.name}">
          ${field.options.map(o => `<option value="${esc(o.value)}"${o.value === value ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
      </div>`;

    case 'photo':
      return `<div class="field" data-photo-field>
        <label for="${id}">${esc(field.label)}</label>
        ${hint}
        <div class="row">
          <img data-photo-preview alt="写真プレビュー"
               src="${esc(value || '')}"
               style="width:110px;height:110px;object-fit:cover;border-radius:10px;border:1px solid var(--line);${value ? '' : 'display:none'}">
          <div class="stack" style="flex:1;min-width:150px">
            <label class="btn btn--sm" style="cursor:pointer">
              📷 写真を撮る／選ぶ
              <input id="${id}" type="file" accept="image/*" capture="environment" hidden data-photo-input>
            </label>
            <button type="button" class="btn btn--sm btn--danger" data-photo-clear${value ? '' : ' hidden'}>写真を削除</button>
          </div>
        </div>
      </div>`;

    case 'geo':
      return `<div class="field" data-geo-field>
        <label>${esc(field.label)}</label>
        ${hint}
        <div class="row row--tight">
          <input type="text" name="lat" inputmode="decimal" placeholder="緯度" value="${esc(values.lat ?? '')}" style="flex:1;min-width:110px">
          <input type="text" name="lng" inputmode="decimal" placeholder="経度" value="${esc(values.lng ?? '')}" style="flex:1;min-width:110px">
        </div>
        <div class="row row--tight" style="margin-top:6px">
          <button type="button" class="btn btn--sm" data-geo-here>📍 現在地から入力</button>
          <button type="button" class="btn btn--sm" data-geo-search>🔎 住所から検索</button>
        </div>
        <div class="row row--tight" style="margin-top:6px">
          <label class="small muted" for="f_heading" style="min-width:6.5em">向き（0〜359°）</label>
          <input id="f_heading" type="number" name="heading" min="0" max="359" step="15"
                 value="${esc(values.heading ?? 0)}" style="width:110px">
          <span class="small muted">0=北 / 90=東 / 180=南 / 270=西</span>
        </div>
        <p class="small muted" data-geo-status style="margin:6px 0 0"></p>
      </div>`;

    case 'embed':
      return `<div class="field">
        <label for="${id}">${esc(field.label)}</label>
        ${hint}
        <textarea id="${id}" name="${field.name}" placeholder="&lt;iframe src=&quot;https://www.google.com/maps/embed?pb=…&quot;&gt; を貼り付け">${esc(value)}</textarea>
      </div>`;

    default:
      return `<div class="field">
        <label for="${id}">${esc(field.label)}</label>
        ${hint}
        <input id="${id}" type="${field.type === 'url' ? 'url' : field.type || 'text'}"
               name="${field.name}" value="${esc(value)}"
               placeholder="${esc(field.placeholder || '')}"${field.required ? ' required' : ''}>
      </div>`;
  }
}

/**
 * フォームをモーダルで開く。保存されたら値のオブジェクト、キャンセルなら null を返す。
 * photo フィールドは { photo: データURL | '' , photoChanged: boolean } を含む。
 */
export function openForm({ title, fields, values = {}, submitLabel = '保存' }) {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.innerHTML = `
      <form method="dialog" novalidate>
        <div class="dlg__head">${esc(title)}</div>
        <div class="dlg__body">${fields.map(f => fieldHtml(f, values)).join('')}</div>
        <div class="dlg__foot">
          <button type="button" class="btn" data-cancel>キャンセル</button>
          <button type="submit" class="btn btn--primary">${esc(submitLabel)}</button>
        </div>
      </form>`;
    document.body.appendChild(dlg);

    let photo = values.photo || '';
    let photoChanged = false;

    // 写真フィールド
    const photoField = dlg.querySelector('[data-photo-field]');
    if (photoField) {
      const input = photoField.querySelector('[data-photo-input]');
      const preview = photoField.querySelector('[data-photo-preview]');
      const clearBtn = photoField.querySelector('[data-photo-clear]');
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        try {
          photo = await compressImage(file);
          photoChanged = true;
          preview.src = photo;
          preview.style.display = '';
          clearBtn.hidden = false;
        } catch (err) {
          toast(err.message);
        }
      });
      clearBtn.addEventListener('click', () => {
        photo = '';
        photoChanged = true;
        preview.style.display = 'none';
        clearBtn.hidden = true;
      });
    }

    // 位置フィールド
    const geoField = dlg.querySelector('[data-geo-field]');
    if (geoField) {
      const latEl = geoField.querySelector('[name="lat"]');
      const lngEl = geoField.querySelector('[name="lng"]');
      const headEl = geoField.querySelector('[name="heading"]');
      const status = geoField.querySelector('[data-geo-status]');

      geoField.querySelector('[data-geo-here]').addEventListener('click', async e => {
        const btn = e.currentTarget;
        btn.disabled = true;
        status.textContent = '現在地を取得しています…';
        try {
          const pos = await currentPosition();
          latEl.value = pos.lat;
          lngEl.value = pos.lng;
          if (pos.heading !== null) headEl.value = pos.heading;
          status.textContent = `現在地を入力しました（誤差およそ ${pos.accuracy}m）`;
        } catch (err) {
          status.textContent = err.message;
        } finally {
          btn.disabled = false;
        }
      });

      geoField.querySelector('[data-geo-search]').addEventListener('click', async e => {
        const btn = e.currentTarget;
        const addressEl = dlg.querySelector('[name="address"]');
        const nameEl = dlg.querySelector('[name="name"]');
        const query = (addressEl && addressEl.value.trim()) || (nameEl && nameEl.value.trim()) || '';
        if (!query) {
          status.textContent = '先に住所を入力してください。';
          return;
        }
        btn.disabled = true;
        status.textContent = '住所を検索しています…';
        try {
          const hit = await geocode(query);
          if (!hit) {
            status.textContent = '見つかりませんでした。地名を詳しく入力してみてください。';
          } else {
            latEl.value = hit.lat;
            lngEl.value = hit.lng;
            status.textContent = `候補：${hit.label}`;
          }
        } catch (err) {
          status.textContent = err.message;
        } finally {
          btn.disabled = false;
        }
      });
    }

    const form = dlg.querySelector('form');
    let done = false;

    form.addEventListener('submit', event => {
      event.preventDefault();
      const raw = new FormData(form);
      const out = {};
      for (const [key, value] of raw.entries()) out[key] = String(value).trim();

      const required = fields.find(f => f.required && !out[f.name]);
      if (required) {
        toast(`${required.label}を入力してください`);
        const el = form.querySelector(`[name="${required.name}"]`);
        if (el) el.focus();
        return;
      }

      if ('lat' in out) {
        out.lat = out.lat === '' ? null : Number(out.lat);
        out.lng = out.lng === '' ? null : Number(out.lng);
        out.heading = Number(out.heading) || 0;
        if (out.lat !== null && !Number.isFinite(out.lat)) out.lat = null;
        if (out.lng !== null && !Number.isFinite(out.lng)) out.lng = null;
      }
      for (const field of fields) {
        if (field.type === 'embed' && field.name in out) {
          const url = normalizeEmbedUrl(out[field.name]);
          if (out[field.name] && !url) {
            toast('Google マップの「地図を埋め込む」HTML／URL を貼り付けてください');
            return;
          }
          out[field.name] = url;
        }
      }
      if (photoField) {
        out.photo = photo;
        out.photoChanged = photoChanged;
      }
      done = true;
      resolve(out);
      dlg.close();
    });

    dlg.querySelector('[data-cancel]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => {
      if (!done) resolve(null);
      dlg.remove();
    });
    dlg.showModal();
  });
}

/* ---------------- 地図（Leaflet / OpenStreetMap） ---------------- */

const mapInstances = new WeakMap();

/**
 * 地点と目印を地図に描く。Leaflet が読めない環境では案内文を出して何もしない。
 * points: [{lat,lng,label,kind:'stop'|'mark',title}]
 */
export function renderMap(container, points, options = {}) {
  if (!container) return null;
  const usable = points.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (!window.L) {
    container.innerHTML = '<p class="empty small">地図を読み込めませんでした（オフラインの可能性があります）</p>';
    return null;
  }
  if (!usable.length) {
    container.innerHTML = '<p class="empty small">位置が登録されていません。地点や目印に緯度経度を設定すると地図に表示されます。</p>';
    return null;
  }

  const old = mapInstances.get(container);
  if (old) { old.remove(); mapInstances.delete(container); }
  container.innerHTML = '';

  const map = window.L.map(container, { scrollWheelZoom: false });
  mapInstances.set(container, map);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);

  const stops = usable.filter(p => p.kind !== 'mark');
  if (stops.length > 1 && options.line !== false) {
    window.L.polyline(stops.map(p => [p.lat, p.lng]), {
      color: '#1f6feb', weight: 4, opacity: .75, dashArray: '10 8',
    }).addTo(map);
  }

  for (const p of usable) {
    const isMark = p.kind === 'mark';
    const icon = window.L.divIcon({
      className: '',
      html: `<div class="pin${isMark ? ' pin--mark' : ''}">${esc(p.label ?? (isMark ? '★' : ''))}</div>`,
      iconSize: isMark ? [22, 22] : [28, 28],
      iconAnchor: isMark ? [11, 11] : [14, 14],
    });
    const marker = window.L.marker([p.lat, p.lng], { icon, title: p.title || '' }).addTo(map);
    if (p.title) marker.bindPopup(`<strong>${esc(p.title)}</strong>${p.memo ? `<br>${esc(p.memo)}` : ''}`);
  }

  const bounds = window.L.latLngBounds(usable.map(p => [p.lat, p.lng]));
  if (options.focus && Number.isFinite(options.focus.lat)) {
    map.setView([options.focus.lat, options.focus.lng], options.zoom || 17);
  } else {
    map.fitBounds(bounds, { padding: [28, 28], maxZoom: options.zoom || 16 });
  }
  setTimeout(() => map.invalidateSize(), 60);
  return map;
}
