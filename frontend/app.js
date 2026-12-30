'use strict';
// FRONT END · schermate e interazioni.
// Qui c'è solo l'interfaccia: tutti i dati passano dalle funzioni di Library (backend/library.js).

const APP_VERSION = '13';
const L = Library;
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const same = (a, b) => (a || '').trim().toLocaleLowerCase('it') === (b || '').trim().toLocaleLowerCase('it');

// ---------- Routing ----------
function parseHash() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs || '') };
}

function buildHash(path, params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  const s = qs.toString();
  return '#' + path + (s ? '?' + s : '');
}

function setHeader(title, { back = false, tab = null } = {}) {
  $('#title').textContent = title;
  $('#backBtn').hidden = !back;
  document.querySelectorAll('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
}

function route() {
  const { parts, query } = parseHash();
  const view = $('#view');
  window.scrollTo(0, 0);
  const [p0, p1] = parts;
  updateBackupBanner(p0);
  if (!p0) return renderBooks(view, query);
  if (p0 === 'libro' && p1) return renderDetail(view, p1);
  if (p0 === 'nuovo') return renderForm(view, null, query);
  if (p0 === 'modifica' && p1) return renderForm(view, p1, query);
  if (p0 === 'liste') return renderLists(view);
  if (p0 === 'esplora') return renderBrowse(view, query);
  if (p0 === 'impostazioni') return renderSettings(view);
  if (p0 === 'esporta') return renderExport(view);
  location.hash = '#/';
}

// ---------- Componenti ----------
function stars(n) {
  if (!n) return '';
  return `<span class="stars" aria-label="${n} stelle su 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
}

function bookCard(b) {
  const meta = [b.author, b.country, b.year].filter(Boolean).map(esc).join(' · ');
  const lists = b.lists.map(L.getList).filter(Boolean);
  return `
    <a class="card" href="#/libro/${b.id}">
      ${b.cover ? `<img class="cover-thumb" src="${esc(b.cover)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
      <div class="card-main">
        <div class="card-title">${esc(b.title)}</div>
        ${meta ? `<div class="card-meta">${meta}</div>` : ''}
        <div class="card-tags">
          ${lists.map(l => `<span class="badge">${l.emoji} ${esc(l.name)}</span>`).join('')}
          ${b.themes.map(t => `<span class="tag">${esc(t)}</span>`).join('')}
        </div>
      </div>
      ${stars(b.rating)}
    </a>`;
}

// ---------- Vista: elenco libri ----------
let filters = {};

function renderBooks(view, query) {
  filters = {
    q: query.get('q') || '',
    lista: query.get('lista') || '',
    autore: query.get('autore') || '',
    paese: query.get('paese') || '',
    tema: query.get('tema') || '',
    ordina: query.get('ordina') || 'recenti',
    raggruppa: query.get('raggruppa') || '',
  };
  const list = filters.lista && L.getList(filters.lista);
  setHeader(list ? `${list.emoji} ${list.name}` : 'Libri', { tab: 'books', back: !!list });

  const opt = (values, sel, allLabel) =>
    `<option value="">${allLabel}</option>` +
    values.map(v => `<option value="${esc(v.value ?? v.label)}" ${same(v.value ?? v.label, sel) ? 'selected' : ''}>${esc(v.label)}${v.count != null ? ` (${v.count})` : ''}</option>`).join('');
  const choice = (key, pairs) => pairs.map(([v, l]) => `<option value="${v}" ${filters[key] === v ? 'selected' : ''}>${l}</option>`).join('');
  const activeCount = ['lista', 'autore', 'paese', 'tema'].filter(k => filters[k]).length;

  view.innerHTML = `
    <div class="search">
      <input id="q" type="search" placeholder="Cerca titolo, autore, tema…" value="${esc(filters.q)}" autocomplete="off">
    </div>
    <details class="filters" ${activeCount ? 'open' : ''}>
      <summary>Filtri e ordinamento${activeCount ? ` · <b>${activeCount} attivi</b>` : ''}</summary>
      <div class="filter-grid">
        <label>Lista<select data-f="lista">${opt(L.allLists().map(l => ({ value: l.id, label: `${l.emoji} ${l.name}` })), filters.lista, 'Tutte')}</select></label>
        <label>Autore<select data-f="autore">${opt(L.distinct('author'), filters.autore, 'Tutti')}</select></label>
        <label>Paese<select data-f="paese">${opt(L.distinct('country'), filters.paese, 'Tutti')}</select></label>
        <label>Tema<select data-f="tema">${opt(L.distinct('theme'), filters.tema, 'Tutti')}</select></label>
        <label>Ordina per<select data-f="ordina">${choice('ordina', [['recenti', 'Aggiunti di recente'], ['titolo', 'Titolo'], ['autore', 'Autore'], ['voto', 'Voto'], ['anno', 'Anno']])}</select></label>
        <label>Raggruppa per<select data-f="raggruppa">${choice('raggruppa', [['', 'Nessuno'], ['autore', 'Autore'], ['paese', 'Paese'], ['tema', 'Tema'], ['lista', 'Lista']])}</select></label>
      </div>
      ${activeCount ? '<button class="link-btn" id="clearFilters">Rimuovi filtri</button>' : ''}
    </details>
    <div id="results"></div>`;

  // replaceState aggiorna l'indirizzo senza ridisegnare: il "indietro" ritrova i filtri
  const sync = () => history.replaceState(null, '', buildHash('/', filters));

  $('#q').addEventListener('input', e => { filters.q = e.target.value; sync(); renderResults(); });
  view.querySelectorAll('select[data-f]').forEach(s => s.addEventListener('change', () => {
    filters[s.dataset.f] = s.value;
    sync();
    if (s.dataset.f === 'lista') return route(); // aggiorna anche il titolo
    renderResults();
  }));
  const clear = $('#clearFilters');
  if (clear) clear.addEventListener('click', () => { location.hash = buildHash('/', { q: filters.q }); });

  renderResults();
}

function renderResults() {
  const el = $('#results');
  if (!el) return;
  if (!L.stats().books) {
    el.innerHTML = `<div class="empty"><p>Ancora nessun libro.</p><a class="btn" href="#/nuovo">＋ Aggiungi il primo libro</a></div>`;
    return;
  }
  const books = L.query(filters);
  if (!books.length) {
    el.innerHTML = `<div class="empty"><p>Nessun libro corrisponde alla ricerca.</p></div>`;
    return;
  }
  const count = `<div class="count">${books.length} ${books.length === 1 ? 'libro' : 'libri'}</div>`;
  if (!filters.raggruppa) {
    el.innerHTML = count + books.map(bookCard).join('');
    return;
  }
  el.innerHTML = count + L.group(books, filters.raggruppa).map(g => `
    <h2 class="group">${esc(g.label)} <small>${g.books.length}</small></h2>
    ${g.books.map(bookCard).join('')}`).join('');
}

// ---------- Vista: scheda libro ----------
function renderDetail(view, id) {
  const b = L.getBook(id);
  if (!b) { location.hash = '#/'; return; }
  setHeader('Libro', { back: true, tab: 'books' });
  const isRead = b.lists.includes(L.READ_LIST);
  const hasReview = isRead || b.rating || b.review;
  const link = (key, val) => `<a href="${buildHash('/', { [key]: val })}">${esc(val)}</a>`;

  view.innerHTML = `
    <article class="detail">
      ${b.cover ? `<img class="cover" src="${esc(b.cover)}" alt="Copertina" onerror="this.remove()">` : ''}
      <h2 class="detail-title">${esc(b.title)}</h2>
      <dl class="facts">
        ${b.author ? `<dt>Autore</dt><dd>${link('autore', b.author)}</dd>` : ''}
        ${b.country ? `<dt>Paese</dt><dd>${link('paese', b.country)}</dd>` : ''}
        ${b.year ? `<dt>Anno</dt><dd>${esc(b.year)}</dd>` : ''}
        ${b.publisher ? `<dt>Editore</dt><dd>${esc(b.publisher)}</dd>` : ''}
        ${b.isbn ? `<dt>ISBN</dt><dd>${esc(b.isbn)}</dd>` : ''}
        ${b.themes.length ? `<dt>Temi</dt><dd class="card-tags">${b.themes.map(t => `<a class="tag" href="${buildHash('/', { tema: t })}">${esc(t)}</a>`).join('')}</dd>` : ''}
      </dl>
      ${b.notes ? `<section><h3>Note</h3><p class="prewrap">${esc(b.notes)}</p></section>` : ''}

      <section>
        <h3>Liste</h3>
        <div class="chips" id="listChips">
          ${L.allLists().map(l => `<button class="chip ${b.lists.includes(l.id) ? 'on' : ''}" data-list="${l.id}">${l.emoji} ${esc(l.name)}</button>`).join('')}
        </div>
      </section>

      <section id="reviewSection" class="review ${hasReview ? '' : 'muted'}">
        <h3>La mia recensione</h3>
        ${hasReview ? '' : '<p class="hint">Quando lo metti in “Già letti” potrai scrivere qui cosa ne pensi.</p>'}
        <div class="rate" id="rate">
          ${[1, 2, 3, 4, 5].map(n => `<button data-rate="${n}" class="${n <= (b.rating || 0) ? 'on' : ''}" aria-label="${n} stelle">★</button>`).join('')}
        </div>
        <label>Letto il<input type="date" id="readDate" value="${esc(b.readDate)}"></label>
        <label>Cosa ne penso<textarea id="review" rows="6" placeholder="Impressioni, citazioni, a chi lo consiglierei…">${esc(b.review)}</textarea></label>
        <button class="btn" id="saveReview">Salva recensione</button>
      </section>

      <div class="actions">
        <a class="btn secondary" href="#/modifica/${b.id}">Modifica dati</a>
        <button class="btn danger" id="deleteBook">Elimina</button>
      </div>
      <p class="hint small">Aggiunto il ${new Date(b.createdAt).toLocaleDateString('it-IT')}</p>
    </article>`;

  $('#listChips').addEventListener('click', e => {
    const btn = e.target.closest('[data-list]');
    if (!btn) return;
    const updated = L.toggleBookList(id, btn.dataset.list);
    renderDetail(view, id);
    if (btn.dataset.list === L.READ_LIST && updated.lists.includes(L.READ_LIST)) {
      $('#reviewSection').scrollIntoView({ behavior: 'smooth' });
      toast('Segnato come letto. Scrivi la recensione!');
    }
  });

  let rating = b.rating || 0;
  $('#rate').addEventListener('click', e => {
    const btn = e.target.closest('[data-rate]');
    if (!btn) return;
    const n = +btn.dataset.rate;
    rating = rating === n ? 0 : n; // ri-toccare la stessa stella toglie il voto
    $('#rate').querySelectorAll('button').forEach(x => x.classList.toggle('on', +x.dataset.rate <= rating));
  });

  $('#saveReview').addEventListener('click', () => {
    L.saveReview(id, { rating, review: $('#review').value, readDate: $('#readDate').value });
    toast('Recensione salvata');
    renderDetail(view, id);
  });

  $('#deleteBook').addEventListener('click', () => {
    if (!confirm(`Eliminare “${b.title}”?`)) return;
    L.deleteBook(id);
    toast('Libro eliminato');
    location.hash = '#/';
  });
}

// ---------- Vista: nuovo / modifica ----------
function renderForm(view, id, query) {
  const b = id ? L.getBook(id) : null;
  if (id && !b) { location.hash = '#/'; return; }
  setHeader(b ? 'Modifica libro' : 'Nuovo libro', { back: true, tab: 'books' });
  const preList = query.get('lista');
  const selected = new Set(b ? b.lists : [preList && L.getList(preList) ? preList : 'da-leggere']);
  const datalist = (idd, field) => `<datalist id="${idd}">${L.distinct(field).map(v => `<option value="${esc(v.label)}">`).join('')}</datalist>`;
  const themes = L.distinct('theme');

  view.innerHTML = `
    <form id="bookForm" class="form" autocomplete="off">
      <section class="isbn-box">
        ${Scanner.supported() ? '<button type="button" class="btn" id="scanBtn">📷 Scansiona il codice ISBN</button>' : ''}
        <div class="isbn-row">
          <input name="isbn" id="isbnInput" inputmode="numeric" placeholder="${Scanner.supported() ? 'oppure scrivi l’ISBN' : 'Scrivi l’ISBN'}" value="${esc(b?.isbn)}" aria-label="ISBN">
          <button type="button" class="btn secondary" id="isbnSearch">Cerca</button>
        </div>
        <div class="isbn-result" id="isbnResult" hidden></div>
        <input type="hidden" name="cover" value="${esc(b?.cover)}">
        <input type="hidden" name="publisher" value="${esc(b?.publisher)}">
      </section>
      <div class="title-field">
        <label>Titolo *<input name="title" required value="${esc(b?.title)}" placeholder="Es. Il barone rampante" autocomplete="off" aria-autocomplete="list" aria-controls="titleSuggest"></label>
        <div class="suggest" id="titleSuggest" role="listbox" hidden></div>
      </div>
      <div class="title-field">
        <label>Autore<input name="author" value="${esc(b?.author)}" placeholder="Es. Italo Calvino" autocomplete="off" aria-autocomplete="list" aria-controls="authorSuggest"></label>
        <div class="suggest" id="authorSuggest" role="listbox" hidden></div>
      </div>
      <div class="row">
        <label>Paese<input name="country" list="dl-country" value="${esc(b?.country)}" placeholder="Es. Italia"></label>
        <label class="narrow">Anno<input name="year" inputmode="numeric" value="${esc(b?.year)}" placeholder="1957"></label>
      </div>
      ${datalist('dl-country', 'country')}
      <label>Temi <span class="hint">(separati da virgola)</span>
        <input name="themes" id="themesInput" value="${esc((b?.themes || []).join(', '))}" placeholder="Es. romanzo storico, guerra, famiglia">
      </label>
      ${themes.length ? `<div class="chips small" id="themeSuggest">${themes.map(t => `<button type="button" class="chip" data-theme="${esc(t.label)}">＋ ${esc(t.label)}</button>`).join('')}</div>` : ''}
      <fieldset>
        <legend>Liste</legend>
        <div class="chips">
          ${L.allLists().map(l => `<label class="chip check"><input type="checkbox" name="lists" value="${l.id}" ${selected.has(l.id) ? 'checked' : ''}> ${l.emoji} ${esc(l.name)}</label>`).join('')}
        </div>
      </fieldset>
      <label>Note<textarea name="notes" rows="4" placeholder="Chi me l'ha consigliato, perché mi incuriosisce…">${esc(b?.notes)}</textarea></label>
      <button class="btn" type="submit">${b ? 'Salva modifiche' : 'Aggiungi libro'}</button>
    </form>`;

  const sugg = $('#themeSuggest');
  if (sugg) sugg.addEventListener('click', addThemeFromChip);

  setupAutoFill(id);

  $('#bookForm').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {
      title: fd.get('title'), author: fd.get('author'), country: fd.get('country'), year: fd.get('year'),
      themes: fd.get('themes'), notes: fd.get('notes'), lists: fd.getAll('lists'),
      isbn: fd.get('isbn'), cover: fd.get('cover'), publisher: fd.get('publisher'),
    };
    try {
      if (b) {
        L.updateBook(id, data);
        toast('Modifiche salvate');
        history.back();
      } else {
        const created = L.addBook(data);
        toast('Libro aggiunto');
        location.replace(`#/libro/${created.id}`);
      }
    } catch (err) {
      toast(err.message);
    }
  });
}

// Compilazione automatica nel modulo: da ISBN (scansione o scritto) o scegliendo un suggerimento mentre si scrive il titolo o l'autore.
// Riempie i campi vuoti, o quelli già compilati da una ricerca precedente; non tocca quello che hai scritto tu.
function setupAutoFill(currentId) {
  const form = $('#bookForm');
  const box = $('#isbnResult');
  const autoFilled = new Set();

  const show = html => { box.hidden = false; box.innerHTML = html; };
  const fill = (name, value, force = false) => {
    const input = form.elements[name];
    if (!value || !input) return;
    if (force || !input.value.trim() || autoFilled.has(name)) {
      input.value = value;
      autoFilled.add(name);
    }
  };

  // Applica i dati trovati al modulo e mostra il riquadro col libro
  function applyInfo(info, { force = [] } = {}) {
    fill('title', info.title, force.includes('title'));
    fill('author', info.author, force.includes('author'));
    fill('year', info.year);
    fill('isbn', info.isbn);
    form.elements.publisher.value = info.publisher || form.elements.publisher.value;
    if (info.cover) form.elements.cover.value = info.cover;
    const dupe = (info.isbn && L.findByIsbn(info.isbn)) ||
      L.query({}).find(x => same(x.title, info.title) && (!info.author || same(x.author, info.author)));
    show(`
      ${dupe && dupe.id !== currentId ? `<p class="warn">Attenzione: hai già <a href="#/libro/${dupe.id}">${esc(dupe.title)}</a></p>` : ''}
      <div class="found">
        ${info.cover ? `<img src="${esc(info.cover)}" alt="" onerror="this.remove()">` : ''}
        <div>
          <b>${esc(info.title)}</b>
          <div class="hint">${esc([info.author, info.publisher, info.year].filter(Boolean).join(' · '))}</div>
          <div class="hint small-left">Dati da ${esc(info.source)}. Controlla anno, paese e temi.</div>
        </div>
      </div>
      ${info.subjects.length ? `<div class="chips small" id="subjectSuggest">${info.subjects.slice(0, 6).map(t => `<button type="button" class="chip" data-theme="${esc(t)}">＋ ${esc(t)}</button>`).join('')}</div>` : ''}`);
    const subj = $('#subjectSuggest');
    if (subj) subj.addEventListener('click', addThemeFromChip);
  }

  async function lookup(raw) {
    const isbn = BookLookup.normalizeIsbn(raw);
    if (!isbn) { show('<p class="hint">ISBN non valido: controlla le cifre (10 o 13).</p>'); return; }
    form.elements.isbn.value = isbn;
    const existing = L.findByIsbn(isbn);
    if (existing && existing.id !== currentId) {
      show(`<p>Hai già questo libro: <a href="#/libro/${existing.id}">${esc(existing.title)}</a></p>`);
      return;
    }
    show('<p class="hint">Cerco il libro…</p>');
    try {
      applyInfo(await BookLookup.byIsbn(isbn));
    } catch (err) {
      show(`<p class="hint">${esc(err.message)}. Puoi compilare i campi a mano.</p>`);
    }
  }

  $('#isbnSearch').addEventListener('click', () => lookup(form.elements.isbn.value));
  form.elements.isbn.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); lookup(form.elements.isbn.value); }
  });
  const scanBtn = $('#scanBtn');
  if (scanBtn) scanBtn.addEventListener('click', async () => {
    const isbn = await Scanner.scan();
    if (isbn) lookup(isbn);
  });

  // ---- suggerimenti mentre si scrive il titolo o l'autore ----
  const choose = (r, force) => {
    applyInfo(r, { force });
    form.querySelector('.isbn-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  setupSuggest(form.elements.title, $('#titleSuggest'), {
    by: 'title',
    onType: () => autoFilled.delete('title'), // il titolo ora l'hai scritto tu
    onChoose: r => choose(r, ['title']),
    empty: 'Nessun libro trovato online: prova ad aggiungere l’autore (es. “barone rampante calvino”) o compila a mano.',
  });
  setupSuggest(form.elements.author, $('#authorSuggest'), {
    by: 'author',
    onType: () => autoFilled.delete('author'),
    // un nome in un altro alfabeto (Достоевский) non sostituisce quello che hai scritto
    onChoose: r => choose(r, /\p{Script=Latin}/u.test(r.author) ? ['title', 'author'] : ['title']),
    empty: 'Nessun titolo trovato online per questo autore: controlla il nome o compila a mano.',
    known: q => L.distinct('author').map(a => a.label).filter(a => !same(a, q) && a.toLocaleLowerCase('it').includes(q.toLocaleLowerCase('it'))).slice(0, 4),
  });
}

// Lista di libri trovati online sotto un campo: si scorre e, arrivati in fondo, carica gli altri risultati.
// known(q): voci già in libreria da proporre in cima (toccandone una si completa il campo e si cerca quella).
function setupSuggest(input, list, { by, onType, onChoose, empty, known = () => [] }) {
  const field = input.closest('.title-field');
  let results = [];
  let search = null;
  let loading = false;
  let timer = null;
  let ctrl = null;

  const hide = () => {
    clearTimeout(timer);
    if (ctrl) ctrl.abort();
    ctrl = null;
    list.hidden = true;
    list.innerHTML = '';
  };

  // La lista occupa lo spazio libero sopra la tastiera; se è poco, porta il campo in alto
  function fit() {
    const vv = window.visualViewport;
    const bottom = () => (vv ? vv.offsetTop + vv.height : innerHeight) - field.getBoundingClientRect().bottom - 12;
    if (bottom() < 260) window.scrollBy(0, field.getBoundingClientRect().top - $('.topbar').offsetHeight - 8);
    list.style.maxHeight = Math.max(200, bottom()) + 'px';
  }

  const itemHtml = (r, i) => `
    <button type="button" class="suggest-item" role="option" data-i="${i}">
      ${r.cover ? `<img src="${esc(r.cover)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : '<span class="noimg">📕</span>'}
      <span><b>${esc(r.title)}</b><small>${esc([r.author, r.year && (r.publisher ? `${r.publisher} ${r.year}` : r.year), r.firstYear && r.firstYear !== r.year ? `prima ed. ${r.firstYear}` : ''].filter(Boolean).join(' · '))}</small></span>
    </button>`;
  // Per autore: intestazione dove iniziano i libri in italiano e dove iniziano gli altri
  const groupHtml = (r, prev) => {
    if (by !== 'author' || (prev ? prev.italian === r.italian : !r.italian)) return '';
    return `<div class="suggest-group">${r.italian ? 'In italiano' : 'Altre edizioni'}</div>`;
  };
  const status = html => { list.querySelector('.suggest-status').innerHTML = html; };

  function start(q) {
    if (ctrl) ctrl.abort();
    ctrl = new AbortController();
    search = BookLookup.createSearch(q, { by, signal: ctrl.signal });
    results = [];
    loading = false;
    const mine = known(q);
    list.innerHTML = `
      <div class="suggest-head"><span class="suggest-count"></span><button type="button" class="suggest-close" data-close>Chiudi</button></div>
      ${mine.length ? `<div class="chips small suggest-known">${mine.map(a => `<button type="button" class="chip" data-known="${esc(a)}">${esc(a)}</button>`).join('')}</div>` : ''}
      <div class="suggest-items"></div>
      <div class="suggest-status"></div>`;
    list.hidden = false;
    list.scrollTop = 0;
    fit();
    loadMore();
  }

  async function loadMore() {
    if (loading || !ctrl || search.done) return;
    const mine = ctrl;
    loading = true;
    status(`<div class="suggest-msg">${results.length ? 'Carico altri titoli…' : 'Cerco online nelle banche dati dei libri…'}</div>`);
    try {
      const fresh = await search.next();
      if (mine !== ctrl) return; // nel frattempo hai scritto altro
      list.querySelector('.suggest-items').insertAdjacentHTML('beforeend', fresh.map((r, i) => groupHtml(r, i ? fresh[i - 1] : results[results.length - 1]) + itemHtml(r, results.length + i)).join(''));
      results = results.concat(fresh);
      status(results.length ? '' : `<div class="suggest-msg">${esc(empty)}</div>`);
      if (results.length) list.querySelector('.suggest-count').textContent = `${results.length}${search.done ? '' : '+'} ${results.length === 1 ? 'titolo' : 'titoli'}`;
      loading = false;
      onScroll(); // se la lista non riempie lo spazio, continua
    } catch (err) {
      if (mine !== ctrl) return;
      loading = false;
      status(`<div class="suggest-msg">${esc(err.message)} <button type="button" class="suggest-close" data-retry>Riprova</button></div>`);
    }
  }

  function onScroll() {
    if (list.querySelector('[data-retry]')) return; // dopo un errore si riprova solo toccando
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 300) loadMore();
  }

  input.addEventListener('input', () => {
    onType();
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 3) { hide(); return; }
    timer = setTimeout(() => start(q), 450);
  });
  input.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  list.addEventListener('scroll', onScroll, { passive: true });
  // il tocco sulla lista non deve far perdere il focus al campo
  list.addEventListener('pointerdown', e => e.preventDefault());
  list.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) { hide(); return; }
    if (e.target.closest('[data-retry]')) { loadMore(); return; }
    const chip = e.target.closest('[data-known]');
    if (chip) { input.value = chip.dataset.known; start(input.value); return; }
    const item = e.target.closest('[data-i]');
    if (!item) return;
    const r = results[+item.dataset.i];
    hide();
    onChoose(r);
  });
  // Si chiude toccando altrove o passando a un altro campo, non quando si abbassa la tastiera per scorrere meglio
  const outside = e => { if (!field.contains(e.target)) hide(); };
  input.form.addEventListener('pointerdown', outside);
  input.form.addEventListener('focusin', outside);
}

function addThemeFromChip(e) {
  const btn = e.target.closest('[data-theme]');
  if (!btn) return;
  const input = $('#themesInput');
  const cur = input.value.split(',').map(t => t.trim()).filter(Boolean);
  if (!cur.some(t => same(t, btn.dataset.theme))) cur.push(btn.dataset.theme);
  input.value = cur.join(', ');
  btn.classList.add('on');
}

// ---------- Vista: liste ----------
function renderLists(view) {
  setHeader('Liste', { tab: 'lists' });
  const none = L.stats().withoutList;
  view.innerHTML = `
    <div class="menu">
      ${L.allLists().map(l => `
        <div class="menu-item">
          <a href="${buildHash('/', { lista: l.id })}"><span class="emoji">${l.emoji}</span>${esc(l.name)}<span class="num">${L.countInList(l.id)}</span></a>
          <button class="icon-btn small" data-edit="${l.id}" aria-label="Modifica lista">✎</button>
        </div>`).join('')}
    </div>
    ${none ? `<p class="hint">${none} ${none === 1 ? 'libro non è' : 'libri non sono'} in nessuna lista.</p>` : ''}
    <form id="newList" class="inline-form">
      <input name="emoji" class="emoji-input" value="📌" aria-label="Emoji">
      <input name="name" placeholder="Nuova lista (es. Regali, Consigliati da…)" required>
      <button class="btn" type="submit">Crea</button>
    </form>`;

  $('#newList').addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try { L.addList(fd.get('name'), fd.get('emoji')); } catch (err) { toast(err.message); }
    renderLists(view);
  });

  view.querySelectorAll('[data-edit]').forEach(btn => btn.addEventListener('click', () => {
    const l = L.getList(btn.dataset.edit);
    const name = prompt('Nome della lista (lascia vuoto per eliminarla):', l.name);
    if (name === null) return;
    try {
      if (!name.trim()) {
        if (l.id === L.READ_LIST) throw new Error('La lista “Già letti” non si può eliminare');
        if (!confirm(`Eliminare la lista “${l.name}”? I libri restano nel database.`)) return;
        L.deleteList(l.id);
      } else {
        L.renameList(l.id, name);
      }
    } catch (err) { toast(err.message); }
    renderLists(view);
  }));
}

// ---------- Vista: esplora per autore / paese / tema ----------
function renderBrowse(view, query) {
  const per = query.get('per') || 'autore';
  setHeader('Esplora', { tab: 'browse' });
  const field = { autore: 'author', paese: 'country', tema: 'theme' }[per] || 'author';
  const values = L.distinct(field);
  view.innerHTML = `
    <div class="segmented">
      ${[['autore', 'Autori'], ['paese', 'Paesi'], ['tema', 'Temi']].map(([k, l]) => `<a href="#/esplora?per=${k}" class="${per === k ? 'on' : ''}">${l}</a>`).join('')}
    </div>
    ${values.length ? `<div class="menu">
      ${values.map(v => `<div class="menu-item"><a href="${buildHash('/', { [per]: v.label })}">${esc(v.label)}<span class="num">${v.count}</span></a></div>`).join('')}
    </div>` : `<div class="empty"><p>Nessun dato ancora: aggiungi ${per === 'tema' ? 'dei temi' : per === 'paese' ? 'il paese' : "l'autore"} ai tuoi libri.</p></div>`}`;
}

// ---------- Vista: altro (statistiche, backup, installazione) ----------
function renderSettings(view) {
  setHeader('Altro', { tab: 'settings' });
  const s = L.stats();
  const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  view.innerHTML = `
    <section class="stats">
      <div><b>${s.books}</b><span>libri</span></div>
      <div><b>${s.read}</b><span>letti</span></div>
      <div><b>${s.reviewed}</b><span>recensiti</span></div>
    </section>
    <p class="hint small">Versione app ${APP_VERSION}</p>

    <section class="panel">
      <h3>Backup su iCloud</h3>
      <p class="hint">I dati restano solo su questo iPhone. Quando il backup è scaduto, all'apertura dell'app compare un promemoria: tocca <b>Salva backup</b>, poi <b>Salva in File</b> → <b>iCloud Drive</b>.</p>
      <label>Ricordami il backup
        <select id="backupEvery">
          ${[['daily', 'Ogni giorno'], ['weekly', 'Ogni settimana'], ['monthly', 'Ogni mese'], ['off', 'Mai']]
            .map(([v, l]) => `<option value="${v}" ${L.backupStatus().every === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </label>
      <p class="hint" id="backupInfo">${backupInfoText()}</p>
      <button class="btn" id="exportJson">💾 Salva backup ora</button>
      <button class="btn secondary" id="exportCsv">Esporta tabella (.csv)</button>
      <a class="btn secondary" href="#/esporta">Esporta elenco per tag (.txt)</a>
      <label class="btn secondary file-btn">Ripristina da backup…<input type="file" id="importFile" accept=".json,application/json" hidden></label>
    </section>

    <section class="panel">
      <h3>Ricerca online dei libri</h3>
      <p class="hint">I dati dei libri arrivano da Open Library e Google Books. Google ha molti più libri italiani, ma senza una chiave personale rifiuta quasi tutte le richieste. La chiave è gratuita: <a href="https://developers.google.com/books/docs/v1/using#APIKey" target="_blank" rel="noopener">come ottenerla</a>.</p>
      <label>Chiave Google Books (facoltativa)
        <input id="googleKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza…" value="${esc(L.getSetting('googleKey'))}">
      </label>
      <button class="btn secondary" id="saveKey">Salva chiave</button>
      <button class="btn secondary" id="diagBtn">Verifica ricerca online</button>
      <div id="diagOut"></div>
    </section>

    ${standalone ? '' : `<section class="panel">
      <h3>Installa sull'iPhone</h3>
      <ol class="hint">
        <li>Apri questa pagina in <b>Safari</b>.</li>
        <li>Tocca il tasto <b>Condividi</b> (il quadrato con la freccia).</li>
        <li>Scegli <b>Aggiungi alla schermata Home</b>.</li>
      </ol>
      <p class="hint">Usa sempre l'icona sulla Home: i dati dell'app installata sono separati da quelli di Safari.</p>
    </section>`}`;

  $('#saveKey').addEventListener('click', async () => {
    const key = $('#googleKey').value.trim();
    await L.setSetting('googleKey', key);
    BookLookup.configure({ googleKey: key });
    toast(key ? 'Chiave salvata: tocca Verifica ricerca online' : 'Chiave rimossa');
  });

  $('#diagBtn').addEventListener('click', async () => {
    const out = $('#diagOut');
    out.innerHTML = '<p class="hint">Verifico… (fino a qualche secondo)</p>';
    const rows = await BookLookup.diagnose();
    out.innerHTML = `<ul class="diag">${rows.map(r => `<li>${r.ok ? '✅' : '❌'} <b>${esc(r.name)}</b>${r.ms ? ` <small>${r.ms} ms</small>` : ''}<br><small>${esc(r.detail)}</small></li>`).join('')}</ul>
      <p class="hint small-left">Versione app: ${APP_VERSION}</p>`;
  });

  $('#exportJson').addEventListener('click', async () => {
    await saveBackup();
    $('#backupInfo').textContent = backupInfoText();
  });
  $('#backupEvery').addEventListener('change', e => {
    L.setBackupFrequency(e.target.value);
    $('#backupInfo').textContent = backupInfoText();
    updateBackupBanner('impostazioni');
  });
  $('#exportCsv').addEventListener('click', () =>
    shareOrDownload(new File([L.exportCSV()], `libri-${L.today()}.csv`, { type: 'text/csv' })));
  $('#importFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = L.parseBackup(await file.text());
      if (!confirm(`Il backup contiene ${data.books.length} libri. Sostituire i dati attuali (${s.books} libri)?`)) return;
      await L.replaceAll(data);
      toast('Backup ripristinato');
      renderSettings(view);
    } catch (err) {
      toast('Impossibile leggere il backup: ' + err.message);
    }
  });
}

// ---------- Vista: esporta elenco .txt scegliendo i tag ----------
function renderExport(view) {
  setHeader('Esporta elenco', { back: true, tab: 'settings' });
  const tags = L.tags();
  const choice = new Map(); // chiave del tag → 'includi' | 'escludi'
  const section = (kind, title) => {
    const items = tags.filter(t => t.kind === kind);
    return items.length ? `
      <h2 class="group">${title}</h2>
      <div class="menu">
        ${items.map(t => `
          <div class="menu-item tag-row" role="group" aria-label="${esc(t.label)}" data-tag="${esc(t.key)}">
            <span class="tag-name">${esc(t.label)} <small>${t.count}</small></span>
            <button type="button" class="chip" data-mode="includi" aria-pressed="false">Includi</button>
            <button type="button" class="chip" data-mode="escludi" aria-pressed="false">Escludi</button>
          </div>`).join('')}
      </div>` : '';
  };

  view.innerHTML = `
    <form id="exportForm">
      <p class="hint">Entrano i libri con <b>almeno uno</b> dei tag inclusi, tranne quelli che hanno un tag escluso. Se non includi nessun tag, si parte da tutti i libri.</p>
      ${section('lista', 'Liste')}
      ${section('tema', 'Temi')}
      <section class="panel">
        <h3 id="exportCount" aria-live="polite"></h3>
        <pre class="txt-preview" id="exportPreview"></pre>
        <button class="btn" type="submit" id="exportTxt">Esporta .txt</button>
      </section>
    </form>`;

  const text = () => {
    const keys = mode => [...choice].filter(([, m]) => m === mode).map(([k]) => k);
    return L.exportTXT({ includi: keys('includi'), escludi: keys('escludi') });
  };
  const update = () => {
    view.querySelectorAll('[data-tag]').forEach(row => row.querySelectorAll('[data-mode]').forEach(btn => {
      const on = choice.get(row.dataset.tag) === btn.dataset.mode;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on);
    }));
    const txt = text();
    const n = txt ? txt.split('\n').length : 0;
    $('#exportCount').textContent = n ? `${n} ${n === 1 ? 'libro' : 'libri'} nel file` : 'Nessun libro con questa scelta';
    $('#exportPreview').textContent = txt;
    $('#exportPreview').hidden = !n;
    $('#exportTxt').disabled = !n;
  };

  $('#exportForm').addEventListener('click', e => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    const { tag } = btn.closest('[data-tag]').dataset;
    if (choice.get(tag) === btn.dataset.mode) choice.delete(tag); // ri-toccare toglie la scelta
    else choice.set(tag, btn.dataset.mode);
    update();
  });
  $('#exportForm').addEventListener('submit', e => {
    e.preventDefault();
    // \uFEFF in testa: senza, l'anteprima di iOS può sbagliare le lettere accentate
    shareOrDownload(new File(['\uFEFF' + text()], `elenco-libri-${L.today()}.txt`, { type: 'text/plain' }));
  });
  update();
}

// Apre il menu Condividi di iOS (da lì: Salva in File → iCloud Drive). Restituisce false se annullato.
async function shareOrDownload(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: file.name }); return true; }
    catch (err) { if (err.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

// ---------- Backup programmato ----------
async function saveBackup() {
  const ok = await shareOrDownload(new File([L.exportJSON()], L.backupFileName(), { type: 'application/json' }));
  if (ok) {
    L.markBackupDone();
    toast('Backup salvato');
  } else {
    toast('Backup annullato');
  }
  updateBackupBanner(parseHash().parts[0]);
  return ok;
}

function backupInfoText() {
  const st = L.backupStatus();
  const fmt = iso => new Date(iso).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
  const last = st.lastAt ? `Ultimo backup: ${fmt(st.lastAt)}.` : 'Nessun backup fatto finora.';
  if (st.every === 'off') return last + ' Promemoria disattivato.';
  if (!st.lastAt) return last;
  if (st.due || new Date(st.nextAt) <= new Date()) return `${last} Il backup è scaduto.`;
  return `${last} Prossimo promemoria: ${fmt(st.nextAt)}.`;
}

// Mostra il promemoria in cima alle pagine principali (non nei moduli) quando il backup è scaduto
function updateBackupBanner(page) {
  const el = $('#backupBanner');
  const st = L.backupStatus();
  const show = st.due && !['nuovo', 'modifica'].includes(page);
  el.hidden = !show;
  if (!show) { el.innerHTML = ''; return; }
  const when = st.daysSince == null ? 'Non hai ancora fatto un backup dei tuoi libri.'
    : st.daysSince === 0 ? 'È ora del backup dei tuoi libri.'
    : `Ultimo backup ${st.daysSince === 1 ? 'ieri' : `${st.daysSince} giorni fa`}.`;
  el.innerHTML = `
    <span class="banner-text">💾 ${when}</span>
    <span class="banner-actions">
      <button class="btn" type="button" data-backup-now>Salva backup</button>
      <button class="link-btn" type="button" data-backup-later>Domani</button>
    </span>`;
  el.querySelector('[data-backup-now]').onclick = () => saveBackup();
  el.querySelector('[data-backup-later]').onclick = () => { L.snoozeBackup(); updateBackupBanner(page); };
}

// Quando riapri l'app dal multitasking, ricontrolla la scadenza
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') updateBackupBanner(parseHash().parts[0]);
});

// ---------- Varie ----------
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

$('#backBtn').addEventListener('click', () => {
  if (history.length > 1) history.back(); else location.hash = '#/';
});
$('#addBtn').addEventListener('click', () => {
  const { parts, query } = parseHash();
  const lista = !parts.length && query.get('lista');
  location.hash = lista ? `#/nuovo?lista=${encodeURIComponent(lista)}` : '#/nuovo';
});
window.addEventListener('hashchange', route);

(async function start() {
  try {
    await L.init({ onSaveError: err => toast('Errore nel salvataggio: ' + err) });
    BookLookup.configure({ googleKey: L.getSetting('googleKey') });
  } catch (err) {
    toast('Errore nel caricamento dati: ' + err);
  }
  route();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    setupAutoUpdate();
  }
})();

// L'iPhone tiene l'app in memoria anche per giorni: senza questo controllo resterebbe alla versione vecchia
// finché non la chiudi del tutto. Cerca aggiornamenti quando torni nell'app e ricarica la pagina,
// ma mai mentre c'è un modulo o un testo aperto, per non perdere quello che stai scrivendo.
function setupAutoUpdate() {
  const sw = navigator.serviceWorker;
  let updating = !!sw.controller; // alla prima installazione non c'è nulla da ricaricare
  let ready = false;
  const reloadIfSafe = () => {
    if (ready && !document.querySelector('#view form, #view textarea')) { ready = false; location.reload(); }
  };
  sw.addEventListener('controllerchange', () => {
    if (updating) { ready = true; reloadIfSafe(); }
    updating = true;
  });
  window.addEventListener('hashchange', reloadIfSafe);
  sw.register('sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
}
