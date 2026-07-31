// 画面遷移（ハッシュルーター）と初期化。
import * as store from './store.js';
import { toast } from './ui.js';
import { renderHome, renderRoute, renderNav, renderRecord, renderSettings } from './views.js';

const titleEl = document.getElementById('appTitle');
const backBtn = document.getElementById('backBtn');
const view = document.getElementById('view');

const ROUTES = [
  { pattern: /^#\/?$/, render: () => renderHome(), title: () => '送迎ルートナビ', tab: '#/' },
  {
    pattern: /^#\/route\/([^/]+)$/,
    render: m => renderRoute(m[1]),
    title: m => {
      const route = store.getRoute(m[1]);
      return route ? route.name : 'ルート';
    },
    back: () => '#/',
    tab: '#/',
  },
  {
    pattern: /^#\/nav\/([^/]+)\/(\d+)$/,
    render: m => renderNav(m[1], Number(m[2])),
    title: m => {
      const route = store.getRoute(m[1]);
      return route ? `▶ ${route.name}` : '順路';
    },
    back: m => `#/route/${m[1]}`,
    tab: '#/',
  },
  { pattern: /^#\/record$/, render: () => renderRecord(), title: () => '目印を記録', tab: '#/record' },
  { pattern: /^#\/settings$/, render: () => renderSettings(), title: () => '設定', tab: '#/settings' },
];

function match(hash) {
  for (const route of ROUTES) {
    const m = hash.match(route.pattern);
    if (m) return { route, m };
  }
  return null;
}

let lastHash = '';

async function router() {
  const hash = location.hash || '#/';
  const hit = match(hash);
  if (!hit) { location.replace('#/'); return; }

  const { route, m } = hit;
  titleEl.textContent = route.title(m);
  document.title = `${route.title(m)}｜送迎ルートナビ`;

  const backTarget = route.back ? route.back(m) : null;
  backBtn.hidden = !backTarget;
  backBtn.onclick = backTarget ? () => { location.hash = backTarget; } : null;

  document.querySelectorAll('.tabbar a').forEach(a => {
    if (a.dataset.tab === route.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  try {
    await route.render(m);
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="empty"><div class="empty__icon">⚠️</div>
      <p>画面を表示できませんでした。</p><p class="small">${err.message}</p></div>`;
  }

  // 別の画面へ移ったときだけ先頭にスクロールする（同じ画面の再描画では位置を保つ）
  if (hash !== lastHash) window.scrollTo({ top: 0 });
  lastHash = hash;
}

async function main() {
  try {
    await store.load();
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="empty"><div class="empty__icon">⚠️</div>
      <p>データを読み込めませんでした。</p>
      <p class="small">プライベートブラウズを使っている場合は、通常のウィンドウでお試しください。</p></div>`;
    return;
  }

  window.addEventListener('hashchange', router);
  await router();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* オフライン対応なしで続行 */ });
  }

  window.addEventListener('online', () => toast('オンラインに戻りました'));
  window.addEventListener('offline', () => toast('オフラインです。地図と動画は表示できません'));
}

main();
