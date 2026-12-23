// BACK END · ricerca dei dati di un libro a partire dall'ISBN.
// Fonti: Google Books (migliore per i libri italiani), poi Open Library come riserva.
// Nessuna chiave richiesta. Restituisce sempre lo stesso formato, qualunque sia la fonte:
// { isbn, title, author, year, publisher, language, subjects: [], cover, source }
const BookLookup = (() => {
  // Accetta ISBN-10 o ISBN-13 con trattini/spazi; restituisce un ISBN-13 valido o null
  function normalizeIsbn(input) {
    const raw = String(input || '').toUpperCase().replace(/[^0-9X]/g, '');
    if (raw.length === 13 && /^\d{13}$/.test(raw)) return valid13(raw) ? raw : null;
    if (raw.length === 10 && /^\d{9}[\dX]$/.test(raw) && valid10(raw)) return to13(raw);
    return null;
  }

  function valid13(s) {
    const sum = [...s].reduce((acc, d, i) => acc + (+d) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0;
  }
  function valid10(s) {
    const sum = [...s].reduce((acc, c, i) => acc + (c === 'X' ? 10 : +c) * (10 - i), 0);
    return sum % 11 === 0;
  }
  function to13(isbn10) {
    const base = '978' + isbn10.slice(0, 9);
    const sum = [...base].reduce((acc, d, i) => acc + (+d) * (i % 2 ? 3 : 1), 0);
    return base + ((10 - (sum % 10)) % 10);
  }

  // Un codice a barre è un libro se è un EAN-13 che inizia con 978 o 979
  function isBookBarcode(code) {
    const n = normalizeIsbn(code);
    return !!n && /^97[89]/.test(n);
  }

  const https = url => (url || '').replace(/^http:/, 'https:');
  const yearOf = s => ((s || '').match(/\d{4}/) || [''])[0];
  // Chiave per ordinare per data di pubblicazione: "2021-05-00"; date parziali completate con zeri, vuota se manca l'anno
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
    gen: 1, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, dic: 12 };
  const dateKey = s => {
    s = String(s || '');
    const y = yearOf(s);
    if (!y) return '';
    const iso = s.match(/(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/);
    if (iso) return `${y}-${iso[2].padStart(2, '0')}-${(iso[3] || '0').padStart(2, '0')}`;
    const m = MONTHS[(s.toLowerCase().match(/[a-z]{3}/) || [''])[0]];
    return `${y}-${String(m || 0).padStart(2, '0')}-00`;
  };

  async function fetchJson(url, timeoutMs = 8000, signal) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    if (signal) signal.addEventListener('abort', () => ctrl.abort(), { once: true });
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('risposta HTTP ' + res.status);
      return await res.json();
    } catch (err) {
      if (signal && signal.aborted) throw err; // annullata perché hai continuato a scrivere
      if (err.name === 'AbortError') throw new Error(`nessuna risposta entro ${timeoutMs / 1000} s`);
      if (err.name === 'TypeError') throw new Error('connessione non riuscita (' + err.message + ')');
      throw err;
    } finally {
      clearTimeout(t);
    }
  }

  // Spiega quale fonte ha fallito e perché, così il problema si vede sul telefono
  function describeFailures(results, names) {
    return names.map((n, i) => `${n}: ${results[i].reason ? results[i].reason.message : 'nessun risultato'}`).join(' · ');
  }

  // Chiave Google Books facoltativa (gratuita): senza chiave Google rifiuta quasi tutte le richieste
  let googleKey = '';
  function configure(opts = {}) {
    if ('googleKey' in opts) googleKey = String(opts.googleKey || '').trim();
  }
  const withKey = url => (googleKey ? `${url}&key=${encodeURIComponent(googleKey)}` : url);

  // ISBN-10 corrispondente a un ISBN-13 978… (le edizioni vecchie sono spesso registrate così)
  function to10(isbn13) {
    if (!/^978\d{10}$/.test(isbn13)) return '';
    const body = isbn13.slice(3, 12);
    const sum = [...body].reduce((acc, d, i) => acc + (+d) * (10 - i), 0);
    const check = (11 - (sum % 11)) % 11;
    return body + (check === 10 ? 'X' : String(check));
  }

  function fromGoogleVolume(v) {
    return {
      title: [v.title, v.subtitle].filter(Boolean).join(': '),
      author: (v.authors || []).join(', '),
      year: yearOf(v.publishedDate),
      publisher: v.publisher || '',
      language: v.language || '',
      subjects: v.categories || [],
      cover: https(v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail)),
      source: 'Google Books',
    };
  }

  async function fromGoogle(isbn) {
    const data = await fetchJson(withKey(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`), googleKey ? 8000 : 4000);
    const v = data.items && data.items[0] && data.items[0].volumeInfo;
    return v ? fromGoogleVolume(v) : null;
  }

  // Open Library, scheda dell'edizione: prova sia l'ISBN-13 sia l'ISBN-10
  async function fromOpenLibrary(isbn) {
    const keys = [isbn, to10(isbn)].filter(Boolean).map(i => 'ISBN:' + i);
    const data = await fetchJson(`https://openlibrary.org/api/books?bibkeys=${keys.join(',')}&jscmd=data&format=json`, 10000);
    const v = keys.map(k => data[k]).find(Boolean);
    if (!v) return null;
    return {
      title: [v.title, v.subtitle].filter(Boolean).join(': '),
      author: (v.authors || []).map(a => a.name).join(', '),
      year: yearOf(v.publish_date),
      publisher: (v.publishers || []).map(p => p.name).join(', '),
      language: '',
      subjects: (v.subjects || []).map(s => s.name).slice(0, 8),
      cover: https(v.cover && (v.cover.medium || v.cover.small)),
      source: 'Open Library',
    };
  }

  // Open Library, ricerca per ISBN: trova anche l'opera quando la scheda di quell'edizione è incompleta
  async function fromOpenLibrarySearch(isbn) {
    const fields = 'title,subtitle,author_name,first_publish_year,cover_i,subject,publisher';
    const data = await fetchJson(`https://openlibrary.org/search.json?isbn=${isbn}&limit=1&fields=${fields}`, 10000);
    const d = (data.docs || [])[0];
    if (!d) return null;
    return {
      title: [d.title, d.subtitle].filter(Boolean).join(': '),
      author: (d.author_name || []).join(', '),
      year: d.first_publish_year ? String(d.first_publish_year) : '',
      publisher: (d.publisher || [])[0] || '',
      language: '',
      subjects: (d.subject || []).slice(0, 8),
      cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : '',
      source: 'Open Library',
    };
  }

  const ISBN_SOURCES = [
    ['Google Books', fromGoogle],
    ['Open Library', fromOpenLibrary],
    ['Open Library (ricerca)', fromOpenLibrarySearch],
  ];

  // Interroga tutte le fonti in parallelo; la prima che risponde (in quest'ordine) dà i dati,
  // le altre completano i campi mancanti (copertina, temi, editore…)
  async function byIsbn(input) {
    const isbn = normalizeIsbn(input);
    if (!isbn) throw new Error('ISBN non valido');
    const settled = await Promise.allSettled(ISBN_SOURCES.map(([, fn]) => fn(isbn)));
    let result = null;
    for (const r of settled) {
      if (r.status !== 'fulfilled' || !r.value) continue;
      if (!result) { result = { ...r.value }; continue; }
      for (const k of Object.keys(r.value)) {
        const empty = Array.isArray(result[k]) ? !result[k].length : !result[k];
        if (empty && k !== 'source') result[k] = r.value[k];
      }
    }
    if (!result) {
      if (settled.every(r => r.status === 'rejected')) {
        throw new Error('Ricerca online non riuscita. ' + describeFailures(settled, ISBN_SOURCES.map(([n]) => n)));
      }
      const googleDown = settled[0].status === 'rejected';
      throw new Error('Questo ISBN non è nelle banche dati gratuite' +
        (googleDown && !googleKey ? ' (Google Books, che ha più libri italiani, risponde solo con una chiave: vedi Altro)' : '') +
        '. Prova a scrivere il titolo e scegli un suggerimento');
    }
    return { isbn, ...result };
  }

  // ---- ricerca per titolo o per autore (per i suggerimenti mentre si scrive) ----
  const key = r => (r.title + '|' + r.author).toLocaleLowerCase('it').replace(/[^\p{L}\p{N}|]+/gu, '');

  // I risultati arrivano a pagine: la lista ne chiede altre man mano che si scorre
  const GOOGLE_PAGE = 40; // massimo consentito da Google
  const OL_PAGE = 50;

  // Google restituisce le singole edizioni (orderBy=newest no: ordina tutto per data e fa salire libri poco pertinenti)
  async function googlePage(q, by, page, signal, italian = false) {
    const query = by === 'author' ? `inauthor:"${q.replace(/"/g, '')}"` : 'intitle:' + q;
    const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=${GOOGLE_PAGE}&startIndex=${page * GOOGLE_PAGE}&printType=books${italian ? '&langRestrict=it' : ''}`;
    const data = await fetchJson(withKey(url), googleKey ? 8000 : 5000, signal); // senza chiave Google risponde spesso 429: in quel caso conta Open Library
    const items = data.items || [];
    const results = items.map(it => it.volumeInfo || {}).filter(v => v.title).map(v => {
      const ids = v.industryIdentifiers || [];
      const isbn = normalizeIsbn((ids.find(i => i.type === 'ISBN_13') || ids.find(i => i.type === 'ISBN_10') || {}).identifier);
      return {
        isbn: isbn || '',
        title: [v.title, v.subtitle].filter(Boolean).join(': '),
        author: (v.authors || []).join(', '),
        year: yearOf(v.publishedDate),
        date: dateKey(v.publishedDate),
        publisher: v.publisher || '',
        language: v.language || '',
        subjects: v.categories || [],
        cover: https(v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail)),
        source: 'Google Books',
      };
    });
    return { results, more: items.length > 0 }; // il totale dichiarato da Google non è affidabile: si va avanti finché risponde
  }

  // Per ogni opera Open Library allega un'edizione: con editions.sort=new è la più recente
  const OL_FIELDS = 'key,title,subtitle,author_name,first_publish_year,isbn,cover_i,subject,publisher,' +
    'editions,editions.title,editions.subtitle,editions.language,editions.publish_date,editions.isbn,editions.publisher,editions.cover_i';
  const fold = t => String(t || '').toLocaleLowerCase('it').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  async function olSearch(params, page, signal) {
    // lang=it privilegia le edizioni italiane senza escludere le altre
    const url = `https://openlibrary.org/search.json?${params}&lang=it&limit=${OL_PAGE}&page=${page + 1}&fields=${OL_FIELDS}`;
    try {
      return (await fetchJson(url + '&editions.sort=new', 10000, signal)).docs || [];
    } catch (err) {
      if (err.name === 'AbortError' || (signal && signal.aborted)) throw err;
      return (await fetchJson(url, 10000, signal)).docs || []; // se l'ordinamento delle edizioni non è accettato
    }
  }

  // Open Library cerca parole intere, ma mentre scrivi l'ultima è spesso incompleta ("nome della ro", "italo calv"):
  // se la ricerca esatta non trova nulla si passa a quella con l'ultima parola parziale, anche per le pagine successive.
  const wordsOf = t => fold(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  function olByTitle(q) {
    const words = q.split(/\s+/);
    const partial = fold(words[words.length - 1]);
    // q= cerca in titolo e autore (anche "calvino barone")
    let mode = { params: 'q=' + encodeURIComponent(q), keep: () => true };
    return async (page, signal) => {
      let docs = await olSearch(mode.params, page, signal);
      if (!docs.length && page === 0 && words.length > 1) {
        mode = {
          params: 'q=' + encodeURIComponent(words.slice(0, -1).join(' ')),
          keep: d => wordsOf(d.title).some(w => w.startsWith(partial)),
        };
        docs = await olSearch(mode.params, page, signal);
      }
      return { results: fromOlDocs(docs.filter(mode.keep)), more: docs.length === OL_PAGE };
    };
  }

  // Due ricerche per lo stesso autore: "italian" solo le opere con un'edizione italiana (e quella edizione, col titolo
  // italiano), "all" tutte. A molte edizioni italiane manca la lingua: si cercano anche per editore, poi fromOlDocs
  // tiene solo quelle in italiano o con ISBN italiano. (Cercare per prefisso ISBN farebbe attendere più di 10 secondi.)
  const ITALIAN = '(language:ita OR publisher:((mondadori NOT random NOT grijalbo NOT sudamericana NOT plaza) OR ' + ['einaudi', 'feltrinelli',
    'adelphi', 'bompiani', 'garzanti', 'rizzoli', 'bur', 'longanesi', 'sellerio', 'laterza', '"il mulino"', 'guanda', 'salani', 'giunti',
    'piemme', '"newton compton"', '"sperling & kupfer"', '"edizioni e/o"', '"edizione e/o"', '"minimum fax"', 'iperborea', 'marsilio',
    '"neri pozza"', '"il saggiatore"', 'utet', '"editrice nord"', '"casa editrice nord"', '"ponte alle grazie"', 'mimesis', 'leggereditore',
    'corbaccio', 'chiarelettere', 'mursia', '"bollati boringhieri"', 'fazi', '"baldini castoldi"', 'fandango', 'voland'].join(' OR ') + '))';
  function olByAuthor(q) {
    // l'apostrofo fa parte del cognome: Open Library trova "d'avenia", non "d" e "avenia"
    const words = fold(q).replace(/[’‘`]/g, "'").split(/[^\p{L}\p{N}']+/u).map(w => w.replace(/^'+|'+$/g, '')).filter(Boolean);
    // anche nelle varianti del nome (Dostoevskij, Dostoevsky…)
    const author = end => `(author_name:(${words.join(' AND ')}${end}) OR author_alternative_name:(${words.join(' AND ')}${end}))`;
    let end = ''; // '*' = ultima parola parziale
    let firstPage = null; // prima pagina di "all", se già scaricata per capire se il nome è completo
    const search = (filter, page, signal) => olSearch('q=' + encodeURIComponent(author(end) + filter), page, signal);
    const page0 = async signal => {
      if (firstPage) return firstPage;
      let docs = await search('', 0, signal);
      if (!docs.length && !end) { end = '*'; docs = await search('', 0, signal); }
      return (firstPage = docs);
    };
    const out = (docs, italian) => ({ results: fromOlDocs(docs, italian).filter(b => !italian || b.italian), more: docs.length === OL_PAGE });
    return {
      async italian(page, signal) {
        if (!words.length) return out([]);
        let docs = await search(' AND ' + ITALIAN, page, signal);
        // nessuna edizione italiana: o l'autore non ne ha, o il nome è ancora incompleto
        if (!docs.length && page === 0) {
          await page0(signal);
          if (end) docs = await search(' AND ' + ITALIAN, page, signal);
        }
        return out(docs, true);
      },
      async all(page, signal) {
        if (!words.length) return out([]);
        return out(page === 0 ? await page0(signal) : await search('', page, signal));
      },
    };
  }

  function fromOlDocs(docs, italian = false) {
    const pickIsbn = list => normalizeIsbn((list || []).find(i => String(i).length === 13) || (list || [])[0]) || '';
    return docs.filter(d => d.title).map(d => {
      const e = (d.editions && d.editions.docs && d.editions.docs[0]) || {}; // edizione più recente dell'opera
      const isItalian = italian && ((e.language || []).includes('ita') || (e.isbn || []).some(i => /^(97888|97912)/.test(String(i).replace(/\D/g, ''))));
      const named = isItalian && e.title ? e : d; // "Delitto e castigo" invece del titolo originale
      const cover = e.cover_i || d.cover_i;
      const first = d.first_publish_year ? String(d.first_publish_year) : '';
      return {
        isbn: pickIsbn(e.isbn) || pickIsbn(d.isbn),
        work: d.key || '',
        italian: !!isItalian,
        title: [named.title, named.subtitle].filter(Boolean).join(': '),
        author: (d.author_name || []).join(', '),
        year: yearOf(e.publish_date && e.publish_date[0]) || first,
        date: dateKey(e.publish_date && e.publish_date[0]) || dateKey(first),
        firstYear: first, // anno della prima pubblicazione dell'opera
        publisher: (e.publisher || [])[0] || (d.publisher || [])[0] || '',
        language: '',
        subjects: (d.subject || []).slice(0, 8),
        cover: cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : '',
        source: 'Open Library',
      };
    });
  }

  // Unisce i doppioni (stesso titolo e autore) tenendo l'edizione più recente e completando i campi mancanti
  function mergeEditions(google, openlib) {
    const merged = new Map();
    // alterna i risultati delle due fonti, così entrambe compaiono tra i primi
    const order = [];
    for (let i = 0; i < Math.max(google.length, openlib.length); i++) {
      if (openlib[i]) order.push(openlib[i]);
      if (google[i]) order.push(google[i]);
    }
    for (const r of order) {
      const k = key(r);
      if (!merged.has(k)) { merged.set(k, { ...r }); continue; }
      const m = merged.get(k);
      // un'altra edizione dello stesso libro, più recente: i suoi dati di edizione prendono il posto di quelli vecchi
      if (r.date > m.date) {
        for (const f of ['isbn', 'year', 'date', 'publisher', 'language', 'cover']) if (r[f]) m[f] = r[f];
      }
      for (const f of Object.keys(r)) {
        const empty = Array.isArray(m[f]) ? !m[f].length : !m[f];
        if (empty && f !== 'source') m[f] = r[f];
      }
      // Open Library ha temi più precisi: hanno la precedenza
      if (r.source === 'Open Library') m.subjects = [...new Set([...r.subjects, ...m.subjects])];
    }
    return [...merged.values()];
  }

  // Prima l'edizione più recente, senza data in fondo (a parità resta l'ordine di pertinenza)
  const byDate = list => list.map((r, i) => ({ r, i }))
    .sort((a, b) => (b.r.date || '').localeCompare(a.r.date || '') || a.i - b.i)
    .map(({ r }) => r);

  // Ricerca a pagine, per titolo (by: 'title', trova anche gli autori) o per autore (by: 'author').
  // next() restituisce i libri nuovi rispetto alle pagine precedenti; done diventa true quando non ce ne sono altri.
  // Per autore ci sono due fasi: prima tutti i libri in italiano (italian: true), poi gli altri.
  const TOP = 6; // per titolo: i più pertinenti restano in cima anche se la lista è lunga
  function createSearch(query, { by = 'title', signal } = {}) {
    const q = String(query || '').trim();
    const source = (name, load) => ({ name, load, page: 0, done: false });
    const google = italian => source('Google Books', (page, sig) => googlePage(q, by, page, sig, italian));
    let stages;
    if (q.length < 3) stages = [];
    else if (by === 'author') {
      const ol = olByAuthor(q);
      stages = [
        { italian: true, sources: [google(true), source('Open Library', ol.italian)] },
        { italian: false, sources: [google(false), source('Open Library', ol.all)] },
      ];
    } else stages = [{ italian: false, sources: [google(false), source('Open Library', olByTitle(q))] }];
    const seen = new Set(); // titolo e autore
    const seenWorks = new Set(); // opere di Open Library: la stessa può tornare con il titolo in un'altra lingua
    let first = true;

    async function next() {
      while (stages.length) {
        const { italian, sources } = stages[0];
        const active = sources.filter(s => !s.done);
        if (!active.length) { stages.shift(); continue; }
        const settled = await Promise.allSettled(active.map(s => s.load(s.page, signal)));
        if (signal && signal.aborted) return [];
        if (settled.every(r => r.status === 'rejected')) { // le fonti restano attive: si può riprovare
          throw new Error('Ricerca online non riuscita. ' + describeFailures(settled, active.map(s => s.name)));
        }
        const pages = { 'Google Books': [], 'Open Library': [] };
        settled.forEach((r, i) => {
          const s = active[i];
          if (r.status === 'fulfilled') {
            pages[s.name] = r.value.results.filter(b => !b.work || !seenWorks.has(b.work));
            pages[s.name].forEach(b => b.work && seenWorks.add(b.work));
            s.page++;
            s.done = !r.value.more;
          } else if (s.name === 'Google Books') {
            s.done = true; // senza chiave rifiuta quasi sempre: inutile insistere a ogni pagina
          }
        });
        if (sources.every(s => s.done)) stages.shift();
        const fresh = mergeEditions(pages['Google Books'], pages['Open Library']).filter(r => !seen.has(key(r)));
        fresh.forEach(r => { seen.add(key(r)); r.italian = italian; });
        if (!fresh.length) continue;
        const top = first && by === 'title' ? TOP : 0;
        first = false;
        return [...byDate(fresh.slice(0, top)), ...byDate(fresh.slice(top))];
      }
      return [];
    }

    return { next, get done() { return !stages.length; } };
  }

  // Verifica dal telefono che le banche dati rispondano (pagina Altro → Verifica ricerca online)
  async function diagnose() {
    const checks = [
      ['Open Library (titolo)', 'https://openlibrary.org/search.json?q=nome%20della%20rosa&lang=it&limit=3&fields=title', d => (d.docs || []).length],
      ['Open Library (ISBN)', 'https://openlibrary.org/api/books?bibkeys=ISBN:9788845278655&jscmd=data&format=json', d => Object.keys(d).length],
      [googleKey ? 'Google Books (con la tua chiave)' : 'Google Books (senza chiave)', withKey('https://www.googleapis.com/books/v1/volumes?q=intitle:nome%20della%20rosa&maxResults=3'), d => (d.items || []).length],
    ];
    const out = [];
    for (const [name, url, count] of checks) {
      const t0 = performance.now();
      try {
        const data = await fetchJson(url, 15000);
        out.push({ name, ok: true, ms: Math.round(performance.now() - t0), detail: `${count(data)} risultati` });
      } catch (err) {
        out.push({ name, ok: false, ms: Math.round(performance.now() - t0), detail: err.message });
      }
    }
    try {
      const t0 = performance.now();
      const r = await byIsbn('9788845278655');
      out.push({ name: 'Ricerca ISBN 9788845278655', ok: true, ms: Math.round(performance.now() - t0), detail: `${r.title} (da ${r.source})` });
    } catch (err) {
      out.push({ name: 'Ricerca ISBN 9788845278655', ok: false, ms: 0, detail: err.message });
    }
    for (const [label, q, by] of [['Suggerimenti per titolo "nome della ro"', 'nome della ro', 'title'], ['Titoli dell\'autore "italo calvino"', 'italo calvino', 'author']]) {
      const t0 = performance.now();
      try {
        const r = await createSearch(q, { by }).next();
        out.push({ name: label, ok: r.length > 0, ms: Math.round(performance.now() - t0), detail: r.length ? `${r.length} titoli: ${r.slice(0, 3).map(x => x.title).join(' / ')}` : 'nessun risultato' });
      } catch (err) {
        out.push({ name: label, ok: false, ms: 0, detail: err.message });
      }
    }
    return out;
  }

  return { normalizeIsbn, isBookBarcode, byIsbn, createSearch, diagnose, configure };
})();
