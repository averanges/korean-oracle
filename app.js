import {localDate, emptyState, validateState, beginRitual, acceptCard, completeRitual} from './state.js?v=b0cc989ae042';

const debugMode = new URLSearchParams(location.search).get('debug') === '1';
const storageKey = debugMode ? 'korean-oracle-debug-v1' : 'korean-oracle-v1';
const main = document.querySelector('#main');
const dialog = document.querySelector('#card-dialog');
const announcement = document.querySelector('#announcement');
let cards = [], spreads = [], advice = [], state = emptyState(), busy = false, showAll = false;
const cardsById = new Map();
const spreadsById = new Map();
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const resourceBase = new URL('./', import.meta.url).href;
const resourceURL = path => resourceBase + path.replace(/^\//, '') + (window.ORACLE_VERSION ? '?v=' + window.ORACLE_VERSION : '');
const asset = path => window.ORACLE_ASSETS?.[path] ?? resourceURL(path);
const formatDate = date => new Date(date + 'T12:00:00').toLocaleDateString('ru-RU', {day:'numeric',month:'long',year:'numeric'});

const transcriptionWords = {
  'Чусо': 'address', 'тынсаном': 'hiking', 'наксси': 'fishing',
  'чонгё': 'religion', 'пёлло': 'not-much', 'Чонхва': 'phone',
  'Кукчок': 'nationality', 'сонмён': 'full-name', 'ёллакчхо': 'contact',
};
const wordDefinitions = {
  address: 'Адрес', hiking: 'Поход в горы', fishing: 'Рыбалка', religion: 'Религия',
  'not-much': 'Не особо, не очень', phone: 'Телефон, телефонный звонок',
  nationality: 'Гражданство', 'full-name': 'Полное имя', contact: 'Контактные данные',
};
const adviceById = new Map();
function prophecyMarkup(text) {
  const pattern = new RegExp('(' + Object.keys(transcriptionWords).join('|') + ')', 'gi');
  const entries = Object.entries(transcriptionWords);
  return text.split(pattern).map(part => {
    const match = entries.find(([word]) => word.toLowerCase() === part.toLowerCase());
    return match ? '<button class="transcription" data-word="' + match[1] + '" aria-expanded="false">' + escape(part) + '</button>' : escape(part);
  }).join('');
}
const wordTip = document.createElement('div');
wordTip.id = 'word-tip';
wordTip.className = 'word-tip';
wordTip.hidden = true;
wordTip.setAttribute('role', 'note');
document.body.append(wordTip);
let tipTrigger = null;
function closeWordTip() {
  tipTrigger?.setAttribute('aria-expanded', 'false');
  tipTrigger?.removeAttribute('aria-describedby');
  tipTrigger = null;
  wordTip.hidden = true;
}
function showWordTip(button) {
  const card = cardsById.get(button.dataset.word);
  if (!card) return;
  if (tipTrigger === button && !wordTip.hidden) return closeWordTip();
  closeWordTip();
  tipTrigger = button;
  button.setAttribute('aria-expanded', 'true');
  button.setAttribute('aria-describedby', wordTip.id);
  wordTip.innerHTML = '<span lang="ko">' + escape(card.korean) + '</span><span>' + escape(wordDefinitions[card.id] ?? card.translation) + '</span>';
  wordTip.hidden = false;
  const rect = button.getBoundingClientRect();
  const tip = wordTip.getBoundingClientRect();
  wordTip.style.left = Math.max(12, Math.min(innerWidth - tip.width - 12, rect.left + rect.width / 2 - tip.width / 2)) + 'px';
  wordTip.style.top = Math.max(12, rect.top >= tip.height + 20 ? rect.top - tip.height - 10 : Math.min(innerHeight - tip.height - 12, rect.bottom + 10)) + 'px';
}

function reportStorageFailure() {
  if (document.querySelector('.storage-message')) return;
  const notice = document.createElement('p');
  notice.className = 'storage-message';
  notice.setAttribute('role', 'status');
  notice.textContent = 'Браузер не сохранил расклад. Разреши локальное хранение, чтобы продолжить его после закрытия.';
  document.body.prepend(notice);
}
function readState() {
  try {
    const raw = localStorage.getItem(storageKey);
    return validateState(raw ? JSON.parse(raw) : null, spreads, cards, advice);
  } catch { reportStorageFailure(); return state; }
}
function saveState() {
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch { reportStorageFailure(); }
}
function todayRitual() { return state.current?.date === localDate() ? state.current : null; }
const preloaded = new Set();
function preloadCurrent() {
  for (const id of todayRitual()?.order ?? []) {
    const url = asset(cardsById.get(id).image);
    if (preloaded.has(url)) continue;
    preloaded.add(url);
    const image = new Image(); image.decoding = 'async'; image.fetchPriority = 'low'; image.src = url;
  }
}
function loadRequiredImage(path) {
  return new Promise((resolve,reject) => {
    const image = new Image();
    const timeout = setTimeout(() => reject(new Error('Image timeout: ' + path)), 30000);
    image.onload = () => { clearTimeout(timeout); resolve(); };
    image.onerror = () => { clearTimeout(timeout); reject(new Error('Image failed: ' + path)); };
    image.src = asset(path);
  });
}
function syncNavigationSpace() {
  const nav = document.querySelector('.navigation');
  const gap = Math.max(0, innerHeight - nav.getBoundingClientRect().top) + 24;
  document.documentElement.style.setProperty('--navigation-space', gap + 'px');
}
new ResizeObserver(syncNavigationSpace).observe(document.querySelector('.navigation'));
window.addEventListener('resize', syncNavigationSpace);
window.visualViewport?.addEventListener('resize', syncNavigationSpace);
function compactCard(card, lazy = false) {
  return '<span class="compact-card"><img class="art" src="' + asset(card.image) + '" alt="" ' +
    (lazy ? 'loading="lazy" ' : '') + 'decoding="async" width="400" height="600">' +
    '<span class="arcana">АРКАН ' + escape(card.arcanaNumber) + '</span>' +
    '<span class="word" lang="ko">' + escape(card.korean) + '</span></span>';
}
function backCard() {
  return '<img class="card-back" src="' + asset('assets/cards/card-back.webp') + '" width="400" height="600" alt="">';
}
function viewRoute() {
  const hash = location.hash.slice(1);
  return hash === 'collection' || hash === 'history' || hash.startsWith('history/') || hash === 'prophecy' ? hash : 'ritual';
}
function navigate(hash) {
  if (viewRoute() === hash) render(); else location.hash = hash;
}
function renderHome() {
  const ritual = todayRitual();
  if (ritual && !ritual.complete) return renderSpread(ritual);
  const complete = ritual?.complete;
  main.innerHTML = '<section class="ritual-page"><p class="eyebrow">Утренний расклад</p><h1>' +
    (complete ? 'Судьба уже высказалась' : 'Три послания судьбы') +
    '</h1><p class="whisper">' + (complete ? 'Новые откровения появятся завтра' : 'Судьба уже сделала свой выбор') +
    '</p><time class="date-label" datetime="' + localDate() + '">' + formatDate(localDate()) +
    '</time><button class="deck-invitation" data-action="' + (complete ? 'result' : 'begin') +
    '" aria-label="' + (complete ? 'Посмотреть сегодняшний расклад' : 'Начать расклад') + '">' + backCard() +
    '</button><button class="ritual-button" data-action="' + (complete ? 'result' : 'begin') + '">' +
    (complete ? 'Посмотреть сегодняшний расклад' : 'Начать расклад') + '</button></section>';
}
function renderSpread(ritual) {
  main.innerHTML = '<section class="ritual-page"><p class="eyebrow">Утренний расклад</p><h1>Открой послания судьбы</h1>' +
    '<p class="whisper">Теперь твоя очередь</p><div class="spread-board">' +
    ritual.order.map((id, i) => {
      const card = cardsById.get(id), opened = ritual.opened.includes(id);
      return '<button class="spread-card' + (opened ? ' opened' : '') + '" style="--index:' + i +
        '" data-card="' + id + '" aria-label="' + (opened ? escape(card.korean) : 'Открыть карту ' + (i+1)) +
        '">' + (opened ? compactCard(card) : backCard()) + '</button>';
    }).join('') + '</div><p class="spread-caption">' +
    (ritual.opened.length === 3 ? 'Три знака сложились в одно послание' : 'Открыто ' + ritual.opened.length + ' из 3 · Выбери любую карту') +
    '</p>' + (ritual.opened.length === 3 ? '<button class="ritual-button" data-action="result">Узнать волю судьбы</button>' : '') + '</section>';
}
function renderProphecy(ritual, historic = false) {
  const spread = spreadsById.get(ritual.spreadId);
  const prophecy = spread.prophecy;
  const message = adviceById.get(ritual.adviceId);
  const farewell = message ? '<div class="advice-star" aria-hidden="true">✦</div><p class="oracle-advice" data-advice-id="' + escape(message.id) + '">' + escape(message.text) + '</p>' : '';
  main.innerHTML = '<section class="prophecy-panel"><p class="eyebrow">' + formatDate(ritual.date) +
    '</p><div class="prophecy-trio">' + ritual.order.map(id => '<button data-view-card="' + id + '" aria-label="Открыть ' +
      escape(cardsById.get(id).korean) + '">' + compactCard(cardsById.get(id)) + '</button>').join('') +
    '</div><p class="eyebrow">Воля судьбы</p><div class="celestial-divider">✧</div>' +
    '<div class="prophecy-text">' + prophecy.split(/\n\s*\n/).map(part => '<p>' + prophecyMarkup(part) + '</p>').join('') + '</div>' + farewell +
    (historic || ritual.complete ? '<a class="ritual-button small" href="#' + (historic ? 'history' : 'ritual') + '">' +
      (historic ? 'Назад к истории' : 'Вернуться к раскладу') + '</a>' :
      '<button class="ritual-button" data-action="complete">Принять предсказание</button>') + '</section>';
}
function renderCollection() {
  const owned = showAll ? cards.map(c => c.id) : state.collection;
  main.innerHTML = '<section class="panel-page"><p class="eyebrow">Личная колода</p><h1>Познанные тайны</h1>' +
    '<p class="panel-subtitle">' + (owned.length ? 'Постигнуто ' + owned.length + ' из 20 тайн' : 'Твоя судьба пока подозрительно пуста') +
    '</p><div class="collection-grid">' + cards.map(card => {
      const opened = owned.includes(card.id);
      return '<div class="collection-item">' + (opened ? '<button data-view-card="' + card.id + '" aria-label="' +
        escape(card.korean) + '">' + compactCard(card,true) + '</button>' :
        '<div class="card-back" aria-label="Нераскрытая карта"><img class="locked" src="' +
        asset('assets/cards/card-back.webp') + '" loading="lazy" alt="" width="400" height="600"></div>') + '</div>';
    }).join('') + '</div></section>';
}
function renderHistory() {
  if (!state.history.length) {
    main.innerHTML = '<section class="empty-page"><p class="eyebrow">Хроника предсказаний</p><h1>Здесь пока тихо</h1>' +
      '<p>Первое завершённое пророчество откроет эту книгу.</p><a class="ritual-button" href="#ritual">К раскладу</a></section>';
    return;
  }
  main.innerHTML = '<section class="panel-page"><p class="eyebrow">Хроника предсказаний</p><h1>Следы судьбы</h1><div class="history-list">' +
    state.history.map((ritual, i) => {
      const spread = spreadsById.get(ritual.spreadId);
      return '<a class="history-entry" href="#history/' + i + '"><time datetime="' + ritual.date + '">' +
        formatDate(ritual.date) + '</time><span class="entry-arrow" aria-hidden="true">→</span><span class="history-words" lang="ko">' +
        ritual.order.map(id => escape(cardsById.get(id).korean)).join(' · ') + '</span></a>';
    }).join('') + '</div></section>';
}
function render() {
  closeWordTip();
  const route = viewRoute();
  document.querySelectorAll('.navigation a').forEach(link => {
    const active = route.startsWith(link.dataset.page) || (link.dataset.page === 'ritual' && route === 'prophecy');
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  });
  if (route === 'collection') return renderCollection();
  if (route === 'history') return renderHistory();
  if (route.startsWith('history/')) {
    const ritual = state.history[Number(route.split('/')[1])];
    return ritual ? renderProphecy(ritual, true) : renderHistory();
  }
  if (route === 'prophecy' && todayRitual()?.opened.length === 3) return renderProphecy(state.current);
  renderHome();
}
function showDetail(card, accepting = false) {
  const examples = card.examples.map(example => '<div class="example"><p class="ko" lang="ko">' +
    escape(example.korean) + '</p><p class="ru">' + escape(example.russian) + '</p></div>').join('');
  dialog.innerHTML = '<button class="close-detail" data-close aria-label="Закрыть карту">×</button><article class="full-card">' +
    '<img class="detail-art" src="' + asset(card.image) + '" alt="' + escape(card.scene) +
    '" width="800" height="600"><span class="detail-arcana">АРКАН ' + escape(card.arcanaNumber) +
    '</span><div class="detail-content"><p id="detail-title" class="detail-korean" lang="ko">' +
    escape(card.korean) + '</p><p class="detail-translation">' + escape(card.translation) +
    '</p><div class="celestial-divider">✧</div><p class="prophecy-text">' + escape(card.prophecy) + '</p>' +
    examples + (card.note ? '<p class="learning-note">' + escape(card.note) + '</p>' : '') +
    '<button class="ritual-button small" data-close>' + (accepting ? 'Принять послание' : 'Закрыть карту') + '</button></div></article>';
  dialog.scrollTop = 0;
  dialog.showModal();
  dialog.querySelector('.close-detail').focus({preventScroll:true});
}
async function openSpreadCard(id, button) {
  if (busy) return;
  state = readState();
  const ritual = todayRitual();
  if (!ritual || !ritual.order.includes(id)) return render();
  const opened = ritual.opened.includes(id);
  if (opened) return showDetail(cardsById.get(id));
  busy = true;
  acceptCard(state,id);
  saveState();
  button.classList.add('revealing');
  try {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) await new Promise(resolve => setTimeout(resolve, 380));
    render();
    showDetail(cardsById.get(id),true);
    announcement.textContent = 'Открыта карта «' + cardsById.get(id).korean + '»';
  } finally { busy = false; }
}
main.addEventListener('click', event => {
  const word = event.target.closest('[data-word]');
  if (word) return showWordTip(word);
  const button = event.target.closest('[data-action],[data-card],[data-view-card]');
  if (!button || busy) return;
  if (button.dataset.viewCard) return showDetail(cardsById.get(button.dataset.viewCard));
  if (button.dataset.card) return openSpreadCard(button.dataset.card,button);
  const action = button.dataset.action;
  state = readState();
  if (action === 'begin') {
    beginRitual(state,spreads,localDate(),null,advice);
    saveState();
    preloadCurrent();
    render();
  } else if (action === 'result') {
    navigate('prophecy');
  } else if (action === 'complete') {
    if (!todayRitual()) return navigate('ritual');
    const spread = spreadsById.get(state.current.spreadId);
    if (state.current.opened.length === 3 && !state.current.complete) {
      completeRitual(state, spread);
      saveState();
    }
    render();
  }
});
document.addEventListener('click', event => {
  if (!event.target.closest('[data-word], #word-tip')) closeWordTip();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeWordTip(); });
window.addEventListener('scroll', closeWordTip, true);
window.addEventListener('resize', closeWordTip);
dialog.addEventListener('click', event => {
  if (event.target.closest('[data-close]')) dialog.close();
  else if (event.target === dialog) {
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  }
});
dialog.addEventListener('close', () => {
  render();
  if (viewRoute() === 'ritual') main.querySelector('.spread-card:not(.opened), [data-action="result"]')?.focus({preventScroll:true});
});
window.addEventListener('hashchange', () => { if (dialog.open) dialog.close(); render(); window.scrollTo(0,0); });
window.addEventListener('storage', event => { if (event.key === storageKey) { state = readState(); render(); } });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !busy) {
    state = readState();
    if (!todayRitual() && dialog.open) dialog.close();
    render();
  }
});
function mountDebug() {
  if (!debugMode) return;
  const panel = document.querySelector('#debug');
  panel.hidden = false;
  panel.innerHTML = '<details><summary>Тестовый оракул</summary><p>Отдельное тестовое сохранение</p><label>Расклад<select id="debug-spread">' +
    spreads.map(s => '<option value="' + s.id + '">' + escape(s.cardIds.map(id => cardsById.get(id).korean).join(' + ')) + '</option>').join('') +
    '</select></label><label>Напутствие<select id="debug-advice"><option value="">Случайное</option>' + advice.map(item => '<option value="' + item.id + '">' + escape(item.id.slice(-2) + ' · ' + item.text) + '</option>').join('') + '</select></label><button id="debug-advice-preview">Проверить пророчество и напутствие</button><button id="debug-begin">Новый тестовый расклад</button><label>Карта<select id="debug-card">' +
    cards.map(c => '<option value="' + c.id + '">' + escape(c.korean) + '</option>').join('') +
    '</select></label><button id="debug-preview">Посмотреть карту</button><button id="debug-collection">Полная колода</button>' +
    '<button id="debug-reset">Сбросить тестовый прогресс</button></details>';
  document.querySelector('#debug-begin').onclick = () => {
    state = readState();
    beginRitual(state,spreads,localDate(),document.querySelector('#debug-spread').value,advice);
    const selectedAdvice = document.querySelector('#debug-advice').value;
    if (selectedAdvice) state.current.adviceId = selectedAdvice;
    saveState(); preloadCurrent(); navigate('ritual'); render();
  };
  document.querySelector('#debug-advice-preview').onclick = () => {
    const selected = spreadsById.get(document.querySelector('#debug-spread').value);
    const message = document.querySelector('#debug-advice').value || advice[0].id;
    renderProphecy({date:localDate(),spreadId:selected.id,order:selected.cardIds,opened:selected.cardIds,complete:true,adviceId:message},true);
  };
  document.querySelector('#debug-preview').onclick = () => showDetail(cardsById.get(document.querySelector('#debug-card').value));
  document.querySelector('#debug-collection').onclick = () => { showAll = true; navigate('collection'); };
  document.querySelector('#debug-reset').onclick = () => { state = emptyState(); showAll = false; saveState(); navigate('ritual'); render(); };
}
async function init() {
  try {
    if (window.ORACLE_DATA) ({cards,spreads,advice = []} = window.ORACLE_DATA);
    else [cards,spreads,advice] = await Promise.all(['cards','spreads','advice'].map(async name => {
      const response = await fetch(resourceURL('data/' + name + '.json'));
      if (!response.ok) throw new Error('Не удалось прочитать колоду');
      return response.json();
    }));
    advice.forEach(item => adviceById.set(item.id,item));
    cards.forEach(card => cardsById.set(card.id,card));
    spreads.forEach(spread => spreadsById.set(spread.id,spread));
    state = readState();
    const background = matchMedia('(min-width:650px)').matches ? 'desktop' : 'mobile';
    await Promise.all([
      loadRequiredImage('assets/backgrounds/' + background + '.webp'),
      loadRequiredImage('assets/cards/card-back.webp'), loadRequiredImage('assets/cards/frame.webp'),
      new Promise((resolve,reject) => {
        const link = document.querySelector('link[href*="style.css"]');
        if (!link || link.sheet) return resolve();
        link.addEventListener('load', resolve, {once:true});
        link.addEventListener('error', reject, {once:true});
        setTimeout(() => link.sheet ? resolve() : reject(new Error('Styles timeout')), 30000);
      }),
    ]);
    mountDebug(); render(); syncNavigationSpace();
    window.ORACLE_BOOT?.done();
    (window.requestIdleCallback ?? (fn => setTimeout(fn, 0)))(preloadCurrent);
  } catch {
    window.ORACLE_BOOT?.fail();
    main.innerHTML = '<section class="empty-page"><h1>Колода задержалась в пути</h1><p>Не удалось загрузить карты. Проверь соединение и обнови страницу.</p><button class="ritual-button" id="retry">Попробовать снова</button></section>';
    document.querySelector('#retry').onclick = () => location.reload();
  }
}
init();

