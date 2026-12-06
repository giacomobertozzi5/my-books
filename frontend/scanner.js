'use strict';
// FRONT END · lettore di codici a barre con la fotocamera.
// Scanner.scan() apre la fotocamera a tutto schermo e restituisce l'ISBN letto (o null se annullato).
// Usa il BarcodeDetector del browser se c'è; su iPhone (Safari non lo ha) usa la libreria ZXing,
// caricata solo la prima volta che si apre lo scanner.
const Scanner = (() => {
  let zxingPromise = null;

  function loadZxing() {
    if (window.ZXing) return Promise.resolve();
    zxingPromise = zxingPromise || new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'frontend/vendor/zxing.min.js';
      s.onload = resolve;
      s.onerror = () => { zxingPromise = null; reject(new Error('Impossibile caricare il lettore di codici')); };
      document.head.appendChild(s);
    });
    return zxingPromise;
  }

  // Restituisce una funzione canvas → testo del codice (o null)
  async function makeDecoder() {
    if ('BarcodeDetector' in window) {
      try {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        if (formats.includes('ean_13')) {
          const detector = new window.BarcodeDetector({ formats: ['ean_13'] });
          return async canvas => {
            const codes = await detector.detect(canvas);
            return codes.length ? codes[0].rawValue : null;
          };
        }
      } catch (_) { /* si passa a ZXing */ }
    }
    await loadZxing();
    const Z = window.ZXing;
    const hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13]);
    hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader();
    reader.setHints(hints);
    return async canvas => {
      try {
        const bitmap = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
        return reader.decode(bitmap).getText();
      } catch (_) {
        return null; // nessun codice in questo fotogramma
      } finally {
        reader.reset();
      }
    };
  }

  function buildOverlay() {
    const el = document.createElement('div');
    el.className = 'scanner';
    el.innerHTML = `
      <video playsinline muted autoplay></video>
      <div class="scanner-frame"><div class="scanner-line"></div></div>
      <p class="scanner-status">Inquadra il codice a barre sul retro del libro</p>
      <div class="scanner-actions">
        <label class="btn secondary">📷 Scatta una foto<input type="file" accept="image/*" capture="environment" hidden></label>
        <button class="btn" type="button" data-cancel>Annulla</button>
      </div>`;
    document.body.appendChild(el);
    return el;
  }

  function scan() {
    return new Promise(async resolve => {
      const overlay = buildOverlay();
      const video = overlay.querySelector('video');
      const status = overlay.querySelector('.scanner-status');
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      let stream = null;
      let done = false;
      let timer = null;

      const finish = value => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (stream) stream.getTracks().forEach(t => t.stop());
        overlay.remove();
        resolve(value);
      };
      const setStatus = msg => { status.textContent = msg; };

      overlay.querySelector('[data-cancel]').addEventListener('click', () => finish(null));

      let decode;
      try {
        decode = await makeDecoder();
      } catch (err) {
        setStatus(err.message);
        return;
      }

      const accept = text => {
        if (text && BookLookup.isBookBarcode(text)) { finish(BookLookup.normalizeIsbn(text)); return true; }
        if (text) setStatus('Questo codice non è un ISBN. Cerca quello che inizia con 978 o 979.');
        return false;
      };

      // Riserva: foto scattata con l'app Fotocamera
      overlay.querySelector('input[type=file]').addEventListener('change', async e => {
        const file = e.target.files[0];
        if (!file) return;
        setStatus('Leggo la foto…');
        try {
          const img = await createImageBitmap(file);
          const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          if (!accept(await decode(canvas))) setStatus('Nessun codice trovato nella foto. Riprova più vicino e con più luce.');
        } catch (_) {
          setStatus('Impossibile leggere la foto.');
        }
      });

      // Fotocamera dal vivo
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (_) {
        setStatus('Fotocamera non disponibile: consenti l\'accesso nelle impostazioni, oppure scatta una foto.');
        return;
      }
      if (done) { stream.getTracks().forEach(t => t.stop()); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});

      const tick = async () => {
        if (done) return;
        const w = video.videoWidth, h = video.videoHeight;
        if (w && h) {
          // Analizza solo la fascia centrale, dove c'è la cornice: più veloce e più preciso
          const cw = Math.round(w * 0.8), ch = Math.round(h * 0.4);
          canvas.width = cw;
          canvas.height = ch;
          ctx.drawImage(video, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, cw, ch);
          if (accept(await decode(canvas))) return;
        }
        timer = setTimeout(tick, 150);
      };
      tick();
    });
  }

  const supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) || 'createImageBitmap' in window;

  return { scan, supported };
})();
