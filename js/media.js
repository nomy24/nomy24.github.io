// 写真の圧縮と、地図・ストリートビュー・動画の URL 組み立て。

/** 端末で撮った写真を長辺 1280px / JPEG に圧縮してデータURLで返す。 */
export function compressImage(file, maxSize = 1280, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('画像を読み込めませんでした'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('画像を読み込めませんでした'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function hasCoords(o) {
  return o && Number.isFinite(Number(o.lat)) && Number.isFinite(Number(o.lng));
}

/** Google マップ（通常の地図）を開くリンク。 */
export function mapLink(o) {
  if (hasCoords(o)) return `https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address || o.name || '')}`;
}

/** Google マップのナビ（経路案内）を開くリンク。 */
export function navLink(o) {
  const dest = hasCoords(o)
    ? `${o.lat},${o.lng}`
    : encodeURIComponent(o.address || o.name || '');
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
}

/** ストリートビューをアプリ／ブラウザで開くリンク（APIキー不要）。 */
export function streetViewLink(o) {
  if (!hasCoords(o)) return null;
  const heading = Number(o.heading) || 0;
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${o.lat},${o.lng}` +
         `&heading=${heading}&pitch=0&fov=80`;
}

/** APIキーがある場合のみ使える、埋め込みストリートビューの URL。 */
export function streetViewEmbed(o, apiKey) {
  if (!apiKey || !hasCoords(o)) return null;
  const heading = Number(o.heading) || 0;
  return `https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(apiKey)}` +
         `&location=${o.lat},${o.lng}&heading=${heading}&pitch=0&fov=90`;
}

/** APIキーがある場合の埋め込み地図。 */
export function placeEmbed(o, apiKey) {
  if (!apiKey) return null;
  const q = hasCoords(o) ? `${o.lat},${o.lng}` : (o.address || o.name || '');
  if (!q) return null;
  return `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(apiKey)}` +
         `&q=${encodeURIComponent(q)}&zoom=17`;
}

/**
 * 貼り付けられた文字列から埋め込み用 URL を取り出す。
 * Google マップの「共有 → 地図を埋め込む」で得られる <iframe src="…/maps/embed?pb=…">、
 * もしくはその URL 自体を受け付ける（APIキー不要で使える経路）。
 */
export function normalizeEmbedUrl(input) {
  const text = (input || '').trim();
  if (!text) return '';
  const fromIframe = text.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
  const url = fromIframe ? fromIframe[1] : text;
  return /^https:\/\/(www\.)?google\.[a-z.]+\/maps\/embed/i.test(url) ? url : '';
}

const YT_PATTERNS = [
  /youtube\.com\/watch\?[^#]*\bv=([\w-]{6,})/i,
  /youtu\.be\/([\w-]{6,})/i,
  /youtube\.com\/shorts\/([\w-]{6,})/i,
  /youtube\.com\/embed\/([\w-]{6,})/i,
];

/**
 * 動画 URL を再生方法に振り分ける。
 *  - YouTube      → { kind: 'youtube', src }
 *  - mp4 等の直リンク → { kind: 'file', src }
 *  - それ以外      → { kind: 'link', src }（新しいタブで開く）
 */
export function resolveVideo(url) {
  const src = (url || '').trim();
  if (!src) return null;
  for (const re of YT_PATTERNS) {
    const m = src.match(re);
    if (m) {
      const start = src.match(/[?&](?:t|start)=(\d+)/);
      return {
        kind: 'youtube',
        src: `https://www.youtube-nocookie.com/embed/${m[1]}?rel=0&playsinline=1` +
             (start ? `&start=${start[1]}` : ''),
      };
    }
  }
  if (/\.(mp4|webm|ogg|ogv|mov)(\?.*)?$/i.test(src)) return { kind: 'file', src };
  return { kind: 'link', src };
}

/** 住所から緯度経度を検索する（OpenStreetMap / Nominatim・利用者操作時のみ呼ぶこと）。 */
export async function geocode(query) {
  const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=ja&q=' +
              encodeURIComponent(query);
  const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
  if (!res.ok) throw new Error('住所検索に失敗しました');
  const list = await res.json();
  if (!list.length) return null;
  return { lat: Number(list[0].lat), lng: Number(list[0].lon), label: list[0].display_name };
}

/** 現在地を取得する。 */
export function currentPosition(options = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('この端末では現在地を取得できません'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({
        lat: Number(pos.coords.latitude.toFixed(6)),
        lng: Number(pos.coords.longitude.toFixed(6)),
        heading: Number.isFinite(pos.coords.heading) ? Math.round(pos.coords.heading) : null,
        accuracy: Math.round(pos.coords.accuracy || 0),
      }),
      err => reject(new Error(
        err.code === err.PERMISSION_DENIED
          ? '位置情報の利用が許可されていません'
          : '現在地を取得できませんでした'
      )),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000, ...options }
    );
  });
}
