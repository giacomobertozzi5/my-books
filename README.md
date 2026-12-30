# I miei libri

Web app personale (PWA) per tenere il database dei libri da leggere, da installare sulla schermata Home dell'iPhone. Niente App Store, niente Mac, niente account.

## Cosa fa

- **Libri** con titolo, autore, paese, anno, temi e note.
- **Suggerimenti dal titolo o dall'autore**: mentre scrivi il titolo compaiono i libri corrispondenti; scrivendo nel campo Autore compaiono tutti i titoli di quell'autore, prima quelli in italiano. La lista si scorre e carica altri risultati arrivando in fondo; scegliendo un libro si compilano titolo, autore, anno, ISBN, editore e copertina.
- **Scansione ISBN** con la fotocamera (o scrivendo il codice): titolo, autore, anno, editore e copertina si compilano da soli, con temi suggeriti. Dati da Open Library e Google Books (per Google conviene una chiave gratuita, da inserire in Altro).
- **Liste**: Da leggere, Da valutare, In lettura, Già letti, più quelle che crei tu.
- **Filtri e raggruppamenti** per autore, paese, tema e lista, con ricerca libera.
- **Esplora** gli autori, i paesi e i temi con il numero di libri per ciascuno.
- **Recensioni**: voto da 1 a 5 stelle, data di lettura e testo. Quando un libro entra in “Già letti” esce da “Da leggere” e “In lettura”.
- **Backup programmato**: scegli la frequenza (giorno, settimana, mese); quando è scaduto l'app te lo ricorda all'apertura e con un tocco lo salvi su iCloud Drive (Salva in File). Anche CSV per Numbers/Excel.
- **Elenco .txt per tag** (da *Altro*): una riga per libro, “titolo - autore”. Per ogni lista o tema scegli se includerlo o escluderlo: entrano i libri con almeno un tag incluso e nessun tag escluso.
- Funziona **offline**.

## Dove stanno i dati

Solo sul telefono, nel database del browser (IndexedDB). Nessun server. Conviene esportare ogni tanto il backup da *Altro → Esporta backup* e salvarlo su iCloud Drive.

## Installazione sull'iPhone

1. Apri l'indirizzo dell'app in **Safari**.
2. Tocca **Condividi** → **Aggiungi alla schermata Home**.
3. Usa sempre l'icona sulla Home: i dati dell'app installata sono separati da quelli di Safari.

## Struttura

Front end e back end sono separati, così si può cambiare una parte senza toccare l'altra.

```
index.html              pagina che carica tutto
backend/storage.js      persistenza: oggi IndexedDB sul telefono (load / save)
backend/library.js      logica dei dati: libri, liste, regole, ricerca, filtri, recensioni, backup
backend/isbn.js         ricerca dei dati di un libro per ISBN, titolo o autore (Google Books, Open Library)
frontend/app.js         schermate e interazioni (usa solo le funzioni di Library)
frontend/scanner.js     lettore di codici a barre con la fotocamera
frontend/vendor/        libreria ZXing (Apache 2.0) per leggere i codici su iPhone
frontend/styles.css     aspetto grafico (chiaro/scuro automatico)
sw.js                   funzionamento offline
manifest.webmanifest    nome e icona per la schermata Home
```

- Per sincronizzare i dati su un server o su iCloud in futuro basta riscrivere `backend/storage.js` mantenendo `load()` e `save(state)`.
- Per rifare la grafica si lavora solo in `frontend/`.

## Sviluppo

Nessuna dipendenza né build: HTML, CSS e JavaScript puri. Per provarla in locale:

```sh
python3 -m http.server 8000
```

e apri http://localhost:8000. Dopo una modifica ai file, aumenta la versione di `CACHE` in `sw.js` così l'app installata si aggiorna.
