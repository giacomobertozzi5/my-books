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

  async function fromGoogle(isbn) {
    const data = await fetchJson(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`);
    const v = data.items && data.items[0] && data.items[0].volumeInfo;
    if (!v) return null;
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

  async function fromOpenLibrary(isbn) {
    const data = await fetchJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&jscmd=data&format=json`);
    const v = data[`ISBN:${isbn}`];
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

  // Cerca su tutte le fonti e completa i campi mancanti della prima con quelli della seconda
  async function byIsbn(input) {
    const isbn = normalizeIsbn(input);
    if (!isbn) throw new Error('ISBN non valido');
    let result = null;
    const errors = [];
    for (const source of [fromGoogle, fromOpenLibrary]) {
      try {
        const r = await source(isbn);
        if (!r) continue;
        if (!result) { result = r; continue; }
        for (const k of Object.keys(r)) {
          const empty = Array.isArray(result[k]) ? !result[k].length : !result[k];
          if (empty && k !== 'source') result[k] = r[k];
        }
        break;
      } catch (err) {
        errors.push(`${source === fromGoogle ? 'Google Books' : 'Open Library'}: ${err.message}`);
      }
    }
    if (!result) {
      throw new Error(errors.length === 2 ? 'Ricerca online non riuscita. ' + errors.join(' · ') : 'Nessun libro trovato per questo ISBN');
    }
    return { isbn, ...result };
  }

  // ---- ricerca per titolo (per i suggerimenti mentre si scrive) ----
  const key = r => (r.title + '|' + r.author).toLocaleLowerCase('it').replace(/[^\p{L}\p{N}|]+/gu, '');

  async function titleFromGoogle(q, signal) {
    const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent('intitle:' + q)}&maxResults=8&printType=books`;
    const data = await fetchJson(url, 5000, signal); // senza chiave Google risponde spesso 429: in quel caso conta Open Library
    return (data.items || []).map(it => it.volumeInfo || {}).filter(v => v.title).map(v => {
      const ids = v.industryIdentifiers || [];
      const isbn = normalizeIsbn((ids.find(i => i.type === 'ISBN_13') || ids.find(i => i.type === 'ISBN_10') || {}).identifier);
      return {
        isbn: isbn || '',
        title: [v.title, v.subtitle].filter(Boolean).join(': '),
        author: (v.authors || []).join(', '),
        year: yearOf(v.publishedDate),
        publisher: v.publisher || '',
        language: v.language || '',
        subjects: v.categories || [],
        cover: https(v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail)),
        source: 'Google Books',
      };
    });
  }

  const OL_FIELDS = 'title,subtitle,author_name,first_publish_year,isbn,cover_i,subject,publisher';
  const fold = t => String(t || '').toLocaleLowerCase('it').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  async function olSearch(q, signal) {
    // q= cerca in titolo e autore (anche "calvino barone"); lang=it privilegia le edizioni italiane senza escludere le altre
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&lang=it&limit=10&fields=${OL_FIELDS}`;
    const data = await fetchJson(url, 10000, signal);
    return data.docs || [];
  }

  async function titleFromOpenLibrary(q, signal) {
    let docs = await olSearch(q, signal);
    // Mentre scrivi l'ultima parola è spesso incompleta ("nome della ro"): Open Library cerca parole intere,
    // quindi se non trova nulla riprova senza l'ultima parola e tiene i titoli che la contengono come inizio di parola
    const words = q.trim().split(/\s+/);
    if (!docs.length && words.length > 1) {
      const partial = fold(words[words.length - 1]);
      const rest = await olSearch(words.slice(0, -1).join(' '), signal);
      docs = rest.filter(d => fold(d.title).split(/[^\p{L}\p{N}]+/u).some(w => w.startsWith(partial)));
    }
    return docs.filter(d => d.title).map(d => ({
      isbn: normalizeIsbn((d.isbn || []).find(i => String(i).length === 13) || (d.isbn || [])[0]) || '',
      title: [d.title, d.subtitle].filter(Boolean).join(': '),
      author: (d.author_name || []).join(', '),
      year: d.first_publish_year ? String(d.first_publish_year) : '', // anno della prima pubblicazione
      publisher: (d.publisher || [])[0] || '',
      language: '',
      subjects: (d.subject || []).slice(0, 8),
      cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : '',
      source: 'Open Library',
    }));
  }

  // Interroga entrambe le fonti in parallelo, unisce i doppioni (stesso titolo e autore) e completa i campi mancanti
  async function searchByTitle(query, { signal, limit = 6 } = {}) {
    const q = String(query || '').trim();
    if (q.length < 3) return [];
    const settled = await Promise.allSettled([titleFromGoogle(q, signal), titleFromOpenLibrary(q, signal)]);
    if (signal && signal.aborted) return [];
    if (settled.every(r => r.status === 'rejected')) {
      throw new Error('Ricerca online non riuscita. ' + describeFailures(settled, ['Google Books', 'Open Library']));
    }
    const [google, openlib] = settled.map(r => (r.status === 'fulfilled' ? r.value : []));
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
      for (const f of Object.keys(r)) {
        const empty = Array.isArray(m[f]) ? !m[f].length : !m[f];
        if (empty && f !== 'source') m[f] = r[f];
      }
      // Open Library dà l'anno della prima edizione e temi più precisi: hanno la precedenza
      if (r.source === 'Open Library') {
        if (r.year) m.year = r.year;
        m.subjects = [...new Set([...r.subjects, ...m.subjects])];
      }
    }
    return [...merged.values()].slice(0, limit);
  }

  // Verifica dal telefono che le banche dati rispondano (pagina Altro → Verifica ricerca online)
  async function diagnose() {
    const checks = [
      ['Open Library (titolo)', 'https://openlibrary.org/search.json?q=nome%20della%20rosa&lang=it&limit=3&fields=title', d => (d.docs || []).length],
      ['Open Library (ISBN)', 'https://openlibrary.org/api/books?bibkeys=ISBN:9788845278655&jscmd=data&format=json', d => Object.keys(d).length],
      ['Google Books', 'https://www.googleapis.com/books/v1/volumes?q=intitle:nome%20della%20rosa&maxResults=3', d => (d.items || []).length],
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
      const r = await searchByTitle('nome della ro');
      out.push({ name: 'Suggerimenti per "nome della ro"', ok: r.length > 0, ms: 0, detail: r.length ? r.slice(0, 3).map(x => x.title).join(' / ') : 'nessun risultato' });
    } catch (err) {
      out.push({ name: 'Suggerimenti per "nome della ro"', ok: false, ms: 0, detail: err.message });
    }
    return out;
  }

  return { normalizeIsbn, isBookBarcode, byIsbn, searchByTitle, diagnose };
})();
