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

  async function fetchJson(url, timeoutMs = 8000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(t);
    }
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
        errors.push(err.message);
      }
    }
    if (!result) {
      throw new Error(errors.length === 2 ? 'Nessuna connessione o servizi non raggiungibili' : 'Nessun libro trovato per questo ISBN');
    }
    return { isbn, ...result };
  }

  return { normalizeIsbn, isBookBarcode, byIsbn };
})();
