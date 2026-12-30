// BACK END · logica dei dati ("API" della libreria).
// Contiene i dati, le regole (es. "Già letti" toglie da "Da leggere"), ricerche,
// filtri, statistiche e backup. Non tocca mai l'interfaccia (niente DOM qui).
// Il front end usa solo le funzioni esportate da Library.
const Library = (() => {
  const READ_LIST = 'letti';
  const DEFAULT_LISTS = [
    { id: 'da-leggere', name: 'Da leggere', emoji: '📖' },
    { id: 'da-valutare', name: 'Da valutare', emoji: '🤔' },
    { id: 'in-lettura', name: 'In lettura', emoji: '🔖' },
    { id: READ_LIST, name: 'Già letti', emoji: '✅' },
  ];
  const BOOK_FIELDS = ['title', 'author', 'country', 'year', 'themes', 'notes', 'lists', 'isbn', 'cover', 'publisher'];

  let state = freshState();
  let saveTimer = null;
  let onError = () => {};

  function freshState() {
    return { version: 1, books: [], lists: DEFAULT_LISTS.map(l => ({ ...l })), backup: defaultBackup(), settings: { googleKey: '' } };
  }

  // Impostazioni del backup: frequenza, data dell'ultimo backup, "ricordamelo più tardi"
  const BACKUP_DAYS = { daily: 1, weekly: 7, monthly: 30, off: Infinity };
  function defaultBackup() {
    return { every: 'weekly', lastAt: '', snoozeUntil: '' };
  }

  // ---- utilità ----
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const now = () => new Date().toISOString();
  const today = () => now().slice(0, 10);
  const norm = s => (s || '').trim().toLocaleLowerCase('it');
  const cmp = (a, b) => (a || '').localeCompare(b || '', 'it', { sensitivity: 'base' });

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => BookStorage.save(state).catch(err => onError(err)), 150);
  }

  function parseThemes(input) {
    const arr = Array.isArray(input) ? input : String(input || '').split(',');
    const seen = new Set();
    return arr.map(t => t.trim()).filter(t => {
      const k = norm(t);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  // Valori distinti (senza badare a maiuscole) di 'author' | 'country' | 'theme', con conteggio
  function distinct(field) {
    const map = new Map();
    for (const b of state.books) {
      const values = field === 'theme' ? (b.themes || []) : [b[field]];
      for (const v of values) {
        if (!v || !v.trim()) continue;
        const k = norm(v);
        if (!map.has(k)) map.set(k, { label: v.trim(), count: 0 });
        map.get(k).count++;
      }
    }
    return [...map.values()].sort((a, b) => cmp(a.label, b.label));
  }

  // Riusa la grafia già esistente ("italo calvino" → "Italo Calvino") per tenere puliti i filtri
  function canonical(field, value) {
    const v = (value || '').trim();
    const hit = distinct(field).find(x => norm(x.label) === norm(v));
    return hit ? hit.label : v;
  }

  function cleanBook(data) {
    const out = {};
    for (const k of BOOK_FIELDS) if (k in data) out[k] = data[k];
    if ('title' in out) out.title = (out.title || '').trim();
    if ('author' in out) out.author = canonical('author', out.author);
    if ('country' in out) out.country = canonical('country', out.country);
    if ('year' in out) out.year = String(out.year || '').trim();
    if ('notes' in out) out.notes = (out.notes || '').trim();
    if ('themes' in out) out.themes = parseThemes(out.themes).map(t => canonical('theme', t));
    if ('lists' in out) out.lists = (out.lists || []).filter(id => getList(id));
    if ('isbn' in out) out.isbn = BookLookup.normalizeIsbn(out.isbn) || String(out.isbn || '').trim();
    if ('cover' in out) out.cover = /^https:\/\//.test(out.cover || '') ? out.cover : '';
    if ('publisher' in out) out.publisher = (out.publisher || '').trim();
    return out;
  }

  // Regola: entrare in "Già letti" toglie da "Da leggere"/"In lettura" e imposta la data di lettura
  function applyReadRule(b, wasRead) {
    if (!wasRead && b.lists.includes(READ_LIST)) {
      b.lists = b.lists.filter(x => x !== 'da-leggere' && x !== 'in-lettura');
      if (!b.readDate) b.readDate = today();
    }
  }

  // ---- libri ----
  function getBook(id) { return state.books.find(b => b.id === id); }

  function findByIsbn(isbn) {
    const n = BookLookup.normalizeIsbn(isbn);
    return n ? state.books.find(b => b.isbn === n) : undefined;
  }

  function addBook(data) {
    const fields = cleanBook(data);
    if (!fields.title) throw new Error('Il titolo è obbligatorio');
    const b = { id: uid(), createdAt: now(), updatedAt: now(), author: '', country: '', year: '', themes: [], notes: '',
      lists: [], isbn: '', cover: '', publisher: '', rating: 0, review: '', readDate: '', ...fields };
    applyReadRule(b, false);
    state.books.push(b);
    persist();
    return b;
  }

  function updateBook(id, data) {
    const b = getBook(id);
    if (!b) throw new Error('Libro non trovato');
    const fields = cleanBook(data);
    if ('title' in fields && !fields.title) throw new Error('Il titolo è obbligatorio');
    const wasRead = b.lists.includes(READ_LIST);
    Object.assign(b, fields, { updatedAt: now() });
    applyReadRule(b, wasRead);
    persist();
    return b;
  }

  function deleteBook(id) {
    state.books = state.books.filter(b => b.id !== id);
    persist();
  }

  function toggleBookList(id, listId) {
    const b = getBook(id);
    const lists = b.lists.includes(listId) ? b.lists.filter(x => x !== listId) : [...b.lists, listId];
    return updateBook(id, { lists });
  }

  // Salva voto/recensione; se il libro ha una recensione finisce automaticamente in "Già letti"
  function saveReview(id, { rating = 0, review = '', readDate = '' }) {
    const b = getBook(id);
    if (!b) throw new Error('Libro non trovato');
    b.rating = Math.max(0, Math.min(5, parseInt(rating) || 0));
    b.review = (review || '').trim();
    b.readDate = readDate || '';
    if ((b.rating || b.review) && !b.lists.includes(READ_LIST)) {
      b.lists.push(READ_LIST);
      applyReadRule(b, false);
    }
    b.updatedAt = now();
    persist();
    return b;
  }

  // ---- tag: liste e temi insieme ----
  // Ogni tag ha una chiave ("lista:letti", "tema:giallo"), così una lista e un tema con lo stesso nome restano distinti
  function tags() {
    return [
      ...state.lists.map(l => ({ key: `lista:${l.id}`, kind: 'lista', label: `${l.emoji} ${l.name}`, count: countInList(l.id) })),
      ...distinct('theme').map(t => ({ key: `tema:${norm(t.label)}`, kind: 'tema', label: t.label, count: t.count })),
    ];
  }

  function hasTag(b, key) {
    return key.startsWith('lista:') ? b.lists.includes(key.slice(6)) : b.themes.some(t => `tema:${norm(t)}` === key);
  }

  // ---- ricerca, filtri, ordinamento, raggruppamento ----
  // criteria: { q, lista, autore, paese, tema, ordina, raggruppa, includi, escludi }
  // includi / escludi: chiavi di tags(). Passa chi ha almeno un tag incluso (o tutti, se non ce ne sono) e nessun tag escluso.
  function query(criteria = {}) {
    const q = norm(criteria.q);
    const { includi = [], escludi = [] } = criteria;
    const books = state.books.filter(b => {
      if (includi.length && !includi.some(k => hasTag(b, k))) return false;
      if (escludi.some(k => hasTag(b, k))) return false;
      if (criteria.lista && !b.lists.includes(criteria.lista)) return false;
      if (criteria.autore && norm(b.author) !== norm(criteria.autore)) return false;
      if (criteria.paese && norm(b.country) !== norm(criteria.paese)) return false;
      if (criteria.tema && !b.themes.some(t => norm(t) === norm(criteria.tema))) return false;
      if (q) {
        const hay = norm([b.title, b.author, b.country, b.themes.join(' '), b.notes, b.review, b.isbn, b.publisher].join(' '));
        if (!q.split(/\s+/).every(w => hay.includes(w))) return false;
      }
      return true;
    });
    const sorters = {
      recenti: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
      titolo: (a, b) => cmp(a.title, b.title),
      autore: (a, b) => cmp(a.author, b.author) || cmp(a.title, b.title),
      voto: (a, b) => (b.rating || 0) - (a.rating || 0) || cmp(a.title, b.title),
      anno: (a, b) => (parseInt(a.year) || 99999) - (parseInt(b.year) || 99999),
    };
    return books.sort(sorters[criteria.ordina] || sorters.recenti);
  }

  // Raggruppa una lista di libri: by = 'autore' | 'paese' | 'tema' | 'lista'
  function group(books, by) {
    const groups = new Map();
    const add = (label, b) => {
      const k = norm(label);
      if (!groups.has(k)) groups.set(k, { label, books: [] });
      groups.get(k).books.push(b);
    };
    for (const b of books) {
      if (by === 'autore') add(b.author || 'Autore sconosciuto', b);
      else if (by === 'paese') add(b.country || 'Paese non indicato', b);
      else if (by === 'tema') (b.themes.length ? b.themes : ['Senza tema']).forEach(t => add(t, b));
      else if (by === 'lista') {
        const ls = b.lists.map(getList).filter(Boolean);
        (ls.length ? ls.map(l => `${l.emoji} ${l.name}`) : ['Nessuna lista']).forEach(n => add(n, b));
      }
    }
    return [...groups.values()].sort((a, b) => cmp(a.label, b.label));
  }

  // ---- liste ----
  function getList(id) { return state.lists.find(l => l.id === id); }
  function allLists() { return state.lists.slice(); }
  function countInList(id) { return state.books.filter(b => b.lists.includes(id)).length; }

  function addList(name, emoji) {
    name = (name || '').trim();
    if (!name) throw new Error('Serve un nome');
    const l = { id: uid(), name, emoji: (emoji || '').trim() || '📌' };
    state.lists.push(l);
    persist();
    return l;
  }

  function renameList(id, name) {
    const l = getList(id);
    if (l && name.trim()) { l.name = name.trim(); persist(); }
    return l;
  }

  function deleteList(id) {
    if (id === READ_LIST) throw new Error('La lista “Già letti” non si può eliminare');
    state.lists = state.lists.filter(l => l.id !== id);
    state.books.forEach(b => { b.lists = b.lists.filter(x => x !== id); });
    persist();
  }

  // ---- statistiche e backup ----
  function stats() {
    return {
      books: state.books.length,
      read: countInList(READ_LIST),
      reviewed: state.books.filter(b => b.review || b.rating).length,
      withoutList: state.books.filter(b => !b.lists.length).length,
    };
  }

  function exportJSON() {
    const { settings, ...data } = state; // le impostazioni (es. la chiave Google) restano sul telefono
    return JSON.stringify({ ...data, exportedAt: now() }, null, 2);
  }

  function exportCSV() {
    const cols = ['Titolo', 'Autore', 'Paese', 'Anno', 'Temi', 'Liste', 'Voto', 'Letto il', 'Recensione', 'Note', 'ISBN', 'Editore'];
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = state.books.map(b => [b.title, b.author, b.country, b.year, b.themes.join(', '),
      b.lists.map(id => getList(id)?.name).filter(Boolean).join(', '), b.rating || '', b.readDate, b.review, b.notes, b.isbn, b.publisher]
      .map(q).join(';'));
    return '﻿' + [cols.map(q).join(';'), ...rows].join('\n');
  }

  // Una riga per libro, "titolo - autore" (solo il titolo se manca l'autore), in ordine di titolo
  function exportTXT({ includi, escludi } = {}) {
    const line = s => (s || '').replace(/\s+/g, ' ').trim();
    return query({ includi, escludi, ordina: 'titolo' })
      .map(b => [line(b.title), line(b.author)].filter(Boolean).join(' - ')).join('\n');
  }

  function parseBackup(text) {
    const data = JSON.parse(text);
    if (!Array.isArray(data.books) || !Array.isArray(data.lists)) throw new Error('file non valido');
    return data;
  }

  async function replaceAll(data) {
    const { backup, settings } = state; // il ripristino non cambia le impostazioni di questo telefono
    state = normalize(data);
    state.backup = backup;
    state.settings = settings;
    await BookStorage.save(state);
  }

  // ---- impostazioni ----
  function getSetting(name) { return state.settings[name]; }
  function setSetting(name, value) {
    state.settings[name] = value;
    clearTimeout(saveTimer);
    return BookStorage.save(state).catch(err => onError(err)); // subito, senza attesa
  }

  // ---- backup programmato ----
  const DAY = 24 * 60 * 60 * 1000;

  function backupStatus(at = new Date()) {
    const b = state.backup;
    const last = b.lastAt ? new Date(b.lastAt) : null;
    const days = BACKUP_DAYS[b.every] ?? 7;
    const nextAt = last ? new Date(last.getTime() + days * DAY) : null;
    const daysSince = last ? Math.floor((at - last) / DAY) : null;
    const snoozed = b.snoozeUntil && new Date(b.snoozeUntil) > at;
    // Scaduto se la frequenza è attiva, ci sono libri, e non c'è mai stato un backup o è passato il periodo
    const due = b.every !== 'off' && state.books.length > 0 && !snoozed && (!last || at >= nextAt);
    let next = nextAt && isFinite(nextAt) ? nextAt : null;
    if (next && snoozed && new Date(b.snoozeUntil) > next) next = new Date(b.snoozeUntil);
    return { every: b.every, lastAt: b.lastAt, nextAt: next ? next.toISOString() : '', daysSince, due };
  }

  function setBackupFrequency(every) {
    if (!(every in BACKUP_DAYS)) throw new Error('Frequenza non valida');
    state.backup.every = every;
    state.backup.snoozeUntil = '';
    persist();
  }

  function markBackupDone(at = new Date()) {
    state.backup.lastAt = at.toISOString();
    state.backup.snoozeUntil = '';
    persist();
  }

  function snoozeBackup(at = new Date()) {
    state.backup.snoozeUntil = new Date(at.getTime() + DAY).toISOString();
    persist();
  }

  function backupFileName() {
    return `libri-backup-${today()}.json`;
  }

  // Completa campi mancanti (dati vecchi o importati)
  function normalize(data) {
    const s = { version: 1, books: data.books || [], lists: data.lists && data.lists.length ? data.lists : freshState().lists,
      backup: { ...defaultBackup(), ...(data.backup || {}) }, settings: { googleKey: '', ...(data.settings || {}) } };
    s.books = s.books.map(b => ({ author: '', country: '', year: '', notes: '', rating: 0, review: '', readDate: '',
      createdAt: now(), ...b, themes: b.themes || [], lists: b.lists || [], id: b.id || uid() }));
    return s;
  }

  async function init({ onSaveError } = {}) {
    if (onSaveError) onError = onSaveError;
    const saved = await BookStorage.load();
    if (saved && Array.isArray(saved.books)) state = normalize(saved);
    BookStorage.requestPersistence();
  }

  return {
    READ_LIST, init, today,
    getBook, findByIsbn, addBook, updateBook, deleteBook, toggleBookList, saveReview,
    query, group, distinct, tags,
    getList, allLists, countInList, addList, renameList, deleteList,
    stats, exportJSON, exportCSV, exportTXT, parseBackup, replaceAll, getSetting, setSetting,
    backupStatus, setBackupFrequency, markBackupDone, snoozeBackup, backupFileName,
  };
})();
