export const STORAGE_VERSION = 1;
export function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
export function shuffled(items, random = Math.random) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
export function emptyState() {
  return {version: STORAGE_VERSION, current: null, collection: [], history: [], queue: [], lastSpreadId: null, adviceQueue: [], lastAdviceId: null};
}
export function validateState(raw, spreads, cards, advice = []) {
  if (!raw || raw.version !== STORAGE_VERSION) return emptyState();
  const cardIds = new Set(cards.map(card => card.id));
  const spreadById = new Map(spreads.map(spread => [spread.id, spread]));
  const adviceIds = new Set(advice.map(item => item.id));
  function validRitual(ritual) {
    const spread = spreadById.get(ritual?.spreadId);
    if (!spread || !/^\d{4}-\d{2}-\d{2}$/.test(ritual.date ?? '') ||
      !Array.isArray(ritual.order) || ritual.order.length !== 3 ||
      new Set(ritual.order).size !== 3 || !spread.cardIds.every(id => ritual.order.includes(id))) return null;
    const opened = [...new Set((Array.isArray(ritual.opened) ? ritual.opened : []).filter(id => ritual.order.includes(id)))];
    return {...ritual, opened, complete: ritual.complete === true && opened.length === 3};
  }
  return {
    version: STORAGE_VERSION,
    current: validRitual(raw.current),
    collection: [...new Set((Array.isArray(raw.collection) ? raw.collection : []).filter(id => cardIds.has(id)))],
    history: (Array.isArray(raw.history) ? raw.history : []).map(validRitual).filter(ritual => ritual?.complete),
    queue: [...new Set((Array.isArray(raw.queue) ? raw.queue : []).filter(id => spreadById.has(id)))],
    lastSpreadId: spreadById.has(raw.lastSpreadId) ? raw.lastSpreadId : null,
    adviceQueue: [...new Set((Array.isArray(raw.adviceQueue) ? raw.adviceQueue : []).filter(id => adviceIds.has(id)))],
    lastAdviceId: adviceIds.has(raw.lastAdviceId) ? raw.lastAdviceId : null,
  };
}
export function beginRitual(state, spreads, date = localDate(), forcedSpreadId = null, advice = []) {
  if (state.current?.date === date && !forcedSpreadId) return state.current;
  if (!state.queue.length) {
    state.queue = shuffled(spreads.map(spread => spread.id));
    if (state.queue[0] === state.lastSpreadId && state.queue.length > 1) state.queue.push(state.queue.shift());
  }
  const spreadId = forcedSpreadId ?? state.queue.shift();
  const spread = spreads.find(item => item.id === spreadId);
  if (!spread) throw new Error('Расклад отсутствует в колоде');
  state.lastSpreadId = spreadId;
  state.current = {date, spreadId, order: shuffled(spread.cardIds), opened: [], complete: false};
  if (advice.length) {
    const ids = new Set(advice.map(item => item.id));
    state.adviceQueue = [...new Set((state.adviceQueue ?? []).filter(id => ids.has(id)))];
    if (!state.adviceQueue.length) {
      state.adviceQueue = shuffled([...ids]);
      if (state.adviceQueue.length > 1 && state.adviceQueue[0] === state.lastAdviceId) state.adviceQueue.push(state.adviceQueue.shift());
    }
    state.current.adviceId = state.adviceQueue.shift();
    state.lastAdviceId = state.current.adviceId;
  }
  return state.current;
}
export function acceptCard(state, id) {
  const ritual = state.current;
  if (!ritual || !ritual.order.includes(id)) return;
  if (!ritual.opened.includes(id)) ritual.opened.push(id);
  if (!state.collection.includes(id)) state.collection.push(id);
}
export function completeRitual(state, spread) {
  const ritual = state.current;
  if (!ritual || ritual.opened.length !== 3 || ritual.complete) return false;
  ritual.complete = true;
  state.history.unshift({...ritual, order: [...ritual.order], opened: [...ritual.opened], title: spread.title, prophecy: spread.prophecy});
  return true;
}
