# HANDOFF â€” Pop-up Trip Book

> Documento per Claude Code. Obiettivo: costruire un motore web riutilizzabile che trasforma un itinerario di 4â€“5 giorni in un **libro pop-up 3D interattivo**. La destinazione cambia a ogni viaggio; il motore no.

---

## 1. Visione in una riga

Un libro pop-up di carta, nel browser, dove **ogni meccanismo cartotecnico Ã¨ un comando d'interfaccia**. Il wow e l'utilitÃ  sono la stessa cosa.

**Principi non negoziabili**
1. **FisicitÃ  credibile.** La carta ha spessore, fibra, pieghe, ombre morbide e inerzia. Niente di "digitale piatto" nella scena.
2. **Il gesto Ã¨ l'interfaccia.** Si trascina, si tira, si gira. I pulsanti esistono solo come fallback accessibile.
3. **Motore â‰  contenuto.** Zero stringhe, coordinate o colori della destinazione nel codice. Tutto arriva da `trip.json` + `theme.json`.
4. **Mobile-first.** Il riferimento Ã¨ un telefono in verticale, usato per strada con una mano.
5. **Funziona offline.** Durante il viaggio non si dipende dalla rete.

---

## 2. Decisioni chiuse

| Tema | Decisione |
|---|---|
| Concept | Libro pop-up |
| ModalitÃ  v1 | **Pianifica** + **In viaggio**. **Ricordo** in v2 (schema dati giÃ  predisposto) |
| Utenti | Autore + compagni di viaggio in **sola lettura** via link |
| Contenuto | Generato da Claude Code a partire da meta + date (skill `trip-popup-generator`), poi rifinito a mano |
| Funzioni pratiche v1 | **Meteo + piano B**, **tempi di spostamento** |
| Hosting | **GitHub Pages** (alternativa Vercel), come **PWA installabile e offline** |
| Device | **Mobile-first**, con layout desktop dedicato |
| Backend | Nessuno. Ogni modifica = Claude Code aggiorna i JSON, fa la build e ripubblica |

---

## 3. Architettura

```
paperplane/
â”œâ”€ engine/                    # il motore, identico per ogni viaggio
â”‚  â”œâ”€ core/                   # scena, camera, renderer, loop, gestione input
â”‚  â”œâ”€ book/                   # rig del libro: copertina, pagine, cerniere, sfoglio
â”‚  â”œâ”€ popups/                 # rig dei pop-up + libreria di archetipi
â”‚  â”‚   â””â”€ archetypes/         # torre, cupola, ponte, ... (definiti come DATI)
â”‚  â”œâ”€ mechanics/              # linguetta, volvella, aletta, tasca, segnalibro
â”‚  â”œâ”€ materials/              # shader carta, inchiostro, ombre
â”‚  â”œâ”€ services/               # meteo, logica "oggi", deep link mappe
â”‚  â”œâ”€ a11y/                   # specchio DOM accessibile + fallback 2D
â”‚  â””â”€ ui/                     # overlay HTML minimi (dettaglio tappa, toast)
â”œâ”€ trips/
â”‚  â””â”€ <slug>/                 # un viaggio = una cartella
â”‚     â”œâ”€ trip.json
â”‚     â”œâ”€ theme.json
â”‚     â””â”€ assets/              # opzionale: copertina, texture dedicate
â”œâ”€ schema/
â”‚  â”œâ”€ trip.schema.json        # JSON Schema, validato in build
â”‚  â””â”€ theme.schema.json
â”œâ”€ scripts/
â”‚  â”œâ”€ validate.ts             # valida i JSON contro gli schema
â”‚  â””â”€ new-trip.ts             # crea lo scaffold di un viaggio
â””â”€ public/                    # manifest PWA, icone
```

**Routing:** `/<slug>/` â†’ carica `trips/<slug>/`. Una sola build serve tutti i viaggi. La home (`/`) Ã¨ una "libreria" con i libri sullo scaffale (nice-to-have, v1.1).

**Stack consigliato**
- **Vite + TypeScript** (strict).
- **Three.js** vanilla, senza React: serve controllo fine su rig e loop, e un bundle leggero.
- **GSAP** per le timeline delle animazioni non fisiche. Molle e inerzia scritte a mano (spring critically damped) per i gesti.
- **troika-three-text** per il testo nella scena (SDF, nitido a ogni zoom).
- **vite-plugin-pwa** (Workbox) per l'offline.
- **Ajv** per validare gli schema in build.
- Niente modelli 3D esterni: **tutta la geometria Ã¨ procedurale**, partendo da sagome 2D. Pesa poco, Ã¨ parametrica e si puÃ² rendere con qualsiasi tema.

---

## 4. Modello dati

### 4.1 `trip.json`

```jsonc
{
  "version": 1,
  "slug": "lisbona-2027",
  "title": "Lisbona",
  "subtitle": "Quattro giorni tra colline e oceano",
  "timezone": "Europe/Lisbon",
  "dates": { "start": "2027-03-12", "end": "2027-03-15" },
  "travellers": ["...", "..."],
  "base": { "name": "Hotel ...", "lat": 38.71, "lng": -9.14 },
  "days": [
    {
      "id": "d1",
      "date": "2027-03-12",
      "title": "Alfama e il fiume",
      "mood": "lento",                       // influenza ritmo e palette della pagina
      "stops": [
        {
          "id": "d1s1",
          "name": "Castelo de SÃ£o Jorge",
          "archetype": "castle",             // chiave della libreria archetipi
          "time": { "start": "09:30", "end": "11:30" },
          "lat": 38.7139, "lng": -9.1334,
          "indoor": false,                   // usato dal motore meteo
          "summary": "Vista su tutta la cittÃ , arrivare all'apertura.",
          "details": "Testo lungo, markdown semplice.",
          "booking": { "required": true, "url": "https://...", "notes": "Biglietto online" },
          "tags": ["vista", "storia"],
          "planB": {                         // alternativa se piove
            "name": "Museu do Azulejo",
            "archetype": "colonnade",
            "lat": 38.7247, "lng": -9.1137,
            "summary": "Al coperto, raggiungibile in 15' di taxi."
          },
          "legToNext": {                     // calcolato in fase di generazione
            "mode": "walk",                  // walk | transit | drive | taxi
            "minutes": 18,
            "distanceKm": 1.3,
            "note": "In discesa, tram 28 come alternativa",
            "mapsUrl": "https://www.google.com/maps/dir/?api=1&origin=...&destination=...&travelmode=walking"
          }
        }
      ]
    }
  ],
  "memories": []                             // v2 â€” modalitÃ  Ricordo. Lasciare vuoto
}
```

**Regole**
- Gli orari si intendono sempre **nel fuso della destinazione** (`timezone`).
- `archetype` deve essere una chiave esistente. Se non c'Ã¨ una corrispondenza buona si usa `generic-building` (fallback garantito).
- `legToNext` manca sull'ultima tappa del giorno.
- `planB` Ã¨ opzionale, ma consigliato per ogni tappa con `indoor: false`.

### 4.2 `theme.json`

```jsonc
{
  "version": 1,
  "palette": {
    "paper": "#F4EDE1",          // fondo carta
    "ink": "#2B2A33",            // testo e linee
    "accent": "#D9583B",         // tappe, sentiero, segnalibro
    "secondary": ["#2E6E8E", "#E8B04B", "#7FA37A"],  // colori dei pop-up
    "shadow": "#3A2E25"
  },
  "paper": {
    "texture": "cotton",         // cotton | kraft | watercolor | linen
    "grain": 0.35,               // 0â€“1
    "thicknessMm": 0.6
  },
  "typography": {
    "display": "Fraunces",       // Google Fonts, caricato e messo in cache dalla PWA
    "body": "Inter"
  },
  "terrain": "coast-hills",      // flat | hills | coast | coast-hills | mountains | lagoon
  "ornament": "azulejo",         // motivo decorativo per bordi e risguardi (pattern procedurale)
  "cover": { "material": "cloth", "emboss": true, "image": null }
}
```

---

## 5. Il libro: struttura e meccaniche

### 5.1 Orientamento
- **Mobile verticale:** il libro si apre **dall'alto verso il basso**, con la piega orizzontale al centro, come un pop-up a 90Â°. La metÃ  alta Ã¨ la **quinta verticale** (cielo, meteo, titolo del giorno); la metÃ  bassa Ã¨ il **pavimento** (terreno, sentiero, tappe). Ãˆ la geometria dei veri pop-up a 90Â° e sfrutta tutto lo schermo verticale.
- **Desktop / orizzontale:** apertura classica sinistraâ€“destra, pop-up a 180Â°.
- Il rig Ã¨ unico; cambia solo l'asse della cerniera e la camera.

### 5.2 Sequenza delle pagine

| Pagina | Contenuto | Meccanica principale |
|---|---|---|
| **Copertina** | Libro chiuso sul tavolo, titolo in rilievo, date | Si apre **trascinando la copertina**. Sotto una soglia di apertura richiude per inerzia, sopra si apre da sola |
| **Risguardo** | Mappa del viaggio che si apre a fisarmonica, un segnaposto per giorno | Tap su un giorno â†’ il libro **sfoglia veloce** fino a quella pagina (riprodurre lo sfoglio rapido vero, non un taglio) |
| **Una doppia pagina per giorno** | Sentiero di carta da mattina a sera, tappe in pop-up lungo il percorso, meteo sulla quinta | Vedi 5.3 |
| **Tasca finale** | Prenotazioni e link utili come cartoncini | Sfili il cartoncino dalla tasca â†’ si ingrandisce |
| **Retro copertina** | Credits del viaggio, data di generazione | â€” |

### 5.3 La doppia pagina del giorno
- **Sentiero:** striscia di carta che va da mattina a sera, con piccoli segni orari stampati. I tratti tra le tappe riportano `legToNext` (icona del mezzo + minuti).
- **Pop-up:** ogni tappa Ã¨ un archetipo che si alza con l'apertura della pagina. L'angolo di sollevamento Ã¨ una funzione dell'angolo di apertura Î¸ (meccanica reale, non un'animazione a tempo).
- **Tap su una tappa:** il modellino si stacca dalla pagina, avanza verso la camera e **ruota di 180Â°**. Sul retro (un cartoncino) ci sono orari, sintesi, prenotazione e il pulsante "Apri in Mappe". Un tap fuori lo rimette al suo posto.
- **Quinta (metÃ  alta):** sole o nuvole di carta montati su perni, piÃ¹ temperatura minima e massima scritte a "inchiostro".

### 5.4 Vocabolario delle meccaniche (ogni meccanismo = una funzione)

| Meccanismo | Funzione | Note |
|---|---|---|
| **Linguetta (pull-tab)** | Mostra il **piano B** di una tappa | Tirandola il modellino ruota e viene sostituito dall'alternativa. Se la probabilitÃ  di pioggia Ã¨ â‰¥ 60% nella fascia oraria della tappa, la linguetta **sporge giÃ ** e lampeggia una volta all'apertura della pagina |
| **Volvella (ruota girevole)** | Fa scorrere l'**ora del giorno** | Ruotandola, sole e ombre si spostano sulla pagina e la tappa attiva si evidenzia. In modalitÃ  In viaggio parte dall'ora attuale |
| **Aletta (flap)** | Note e consigli nascosti | Si solleva con un drag verso l'alto |
| **Segnalibro (nastro)** | **"Oggi"** | Sempre visibile sul bordo. Un tap porta alla pagina del giorno corrente e alla prossima tappa |
| **Tasca** | Prenotazioni | Cartoncini estraibili |

**Fisica dei gesti:** ogni drag ha resistenza, rilascio con molla e un piccolo overshoot. Sui dispositivi che lo supportano, vibrazione breve (`navigator.vibrate(8)`) quando un meccanismo arriva a fine corsa.

### 5.5 ModalitÃ 
- **Pianifica (default prima del viaggio):** il libro completo. Sul risguardo, un conto alla rovescia ai giorni mancanti.
- **In viaggio (automatica tra `dates.start` e `dates.end`, nel fuso della destinazione):** all'apertura il libro va subito alla pagina di oggi. La prossima tappa ha un piccolo alone animato. La volvella parte dall'ora reale. Banner discreto "Prossima tappa tra 25â€² Â· 18â€² a piedi".
- **Ricordo (v2):** usa `memories[]`. Foto incollate come polaroid con angolini di carta, note scritte a mano. **Non implementare in v1**, ma il rig deve prevedere uno slot "attaccabile" su ogni pagina.

---

## 6. Libreria archetipi pop-up

Ogni archetipo Ã¨ **un dato, non un modello**: una lista di pannelli 2D (sagoma SVG + posizione della cerniera + tipo di piega) che il motore trasforma in geometria con uno spessore.

```ts
type Archetype = {
  id: string;
  panels: {
    path: string;                 // sagoma SVG in unitÃ  normalizzate
    hinge: 'v-fold' | 'parallel' | 'floating' | 'layer';
    anchor: [number, number];     // posizione sulla pagina
    depth: number;                // distanza dalla piega
    colorSlot: number;            // indice di palette.secondary
  }[];
};
```

**Set v1 (12 + fallback):** `tower`, `dome`, `bridge`, `arch`, `castle`, `lighthouse`, `ferris-wheel`, `colonnade`, `house-row`, `tree-cluster`, `sea-waves`, `mountain`, `generic-building`.

Meccaniche di piega da implementare (riferimento: cartotecnica pop-up classica):
- **V-fold:** pannello incernierato a cavallo della piega, si alza ad angolo.
- **Parallel fold (box):** volumi che si "estrudono" con l'apertura.
- **Floating layer:** piani paralleli a distanze diverse, effetto profonditÃ  (perfetto per lo skyline di sfondo).
- **Layer piatto:** decorazioni stampate.

---

## 7. Direzione visiva e motion

**Materiale carta (shader custom su `MeshStandardMaterial` via `onBeforeCompile`)**
- Fibra procedurale (noise multi-ottava) modulata da `paper.grain`.
- Leggero subsurface simulato: il bordo controluce schiarisce.
- Bordi dei pannelli con una sottile linea piÃ¹ chiara (lo spessore del taglio).
- Inchiostro "stampato": testo e linee con un minimo di sbavatura e granulositÃ .

**Luce**
- Una luce direzionale calda che fa da "lampada da tavolo", con ombre morbide (PCFSoft, mappa 2048 su desktop, 1024 su mobile), piÃ¹ un'ambient bassa.
- La volvella sposta la direzione della luce.
- Ambient occlusion **cotta in texture** sui contatti carta-carta (niente SSAO a runtime su mobile).

**Camera**
- Inquadratura quasi fissa, leggermente dall'alto. Su mobile, parallasse con il giroscopio (permesso richiesto solo al primo tap, con fallback a parallasse al drag).
- ProfonditÃ  di campo solo su desktop o su GPU capaci (tier detection).

**Tempi e easing**
- Apertura copertina: guidata dal gesto. Chiusura automatica 600 ms con `power3.out`.
- Sollevamento dei pop-up: legato all'angolo Î¸, con un ritardo di 40 ms tra un pannello e l'altro (stagger) e un overshoot dell'8%.
- Flip della tappa (dettaglio): 550 ms, `back.out(1.4)`.
- Sfoglio rapido dal risguardo: 90 ms per pagina, con accelerazione e decelerazione.
- `prefers-reduced-motion`: niente overshoot nÃ© parallasse, transizioni in dissolvenza di 200 ms, pop-up giÃ  alzati.

**Suono (opzionale, spento di default):** fruscio di carta allo sfoglio, "tic" della volvella. Interruttore nel menu.

---

## 8. Servizi

### 8.1 Meteo â€” Open-Meteo (nessuna chiave)
- **Fino a 16 giorni prima:** `https://api.open-meteo.com/v1/forecast` con `hourly=temperature_2m,precipitation_probability,weather_code`, `timezone` del viaggio.
- **Prima dei 16 giorni:** medie storiche dello stesso periodo (Historical Weather API, `archive-api.open-meteo.com`, media degli ultimi 5â€“10 anni). In pagina vanno indicate chiaramente come "medie del periodo", con un'icona diversa.
- **Cache:** l'ultima risposta va in IndexedDB con timestamp. Offline si mostra quella, con l'etÃ  del dato ("aggiornato 6 h fa").
- **Regola piano B:** `precipitation_probability â‰¥ 60` nella fascia oraria `time.startâ€“time.end` di una tappa con `indoor: false` â†’ linguetta sporgente.

### 8.2 Tempi di spostamento
- **Calcolati in fase di generazione** (skill `trip-popup-generator`) e scritti in `legToNext`. A runtime nessuna chiamata API.
- Il pulsante "Apri in Mappe" usa i deep link: Google Maps (`/maps/dir/?api=1&...`) di default, Apple Maps (`maps.apple.com/?saddr=...&daddr=...`) su iOS.

### 8.3 Logica "oggi"
- Tutti i calcoli usano il fuso `trip.timezone` (`Intl.DateTimeFormat`), non quello del dispositivo.
- Prossima tappa = la prima con `time.end` maggiore dell'ora attuale.

---

## 9. PWA, offline, deploy

- `vite-plugin-pwa`: precache di engine, font, `trip.json`, `theme.json` e assets del viaggio. Strategia `StaleWhileRevalidate` per i JSON, `CacheFirst` per i font.
- Manifest generato per viaggio: nome e colori presi dal `theme.json` del viaggio.
- **Deploy:** GitHub Actions â†’ GitHub Pages a ogni push su `main`. La validazione degli schema fa fallire la build se un JSON non Ã¨ valido.
- Ogni viaggio ha il suo link: `https://<user>.github.io/paperplane/<slug>/`.

---

## 10. AccessibilitÃ  e fallback

- **Specchio DOM:** sotto il canvas, una struttura HTML semantica (giorni come `section`, tappe come liste) letta dagli screen reader e navigabile da tastiera. Il focus su un elemento DOM attiva l'evidenziazione della tappa nella scena.
- **Fallback 2D:** senza WebGL2 o su GPU di fascia bassissima, versione "libro di carta piatto" in CSS 3D con le stesse funzioni.
- Ogni meccanica gestuale ha un equivalente con tap o tastiera (es. linguetta = pulsante "Mostra piano B").
- Contrasto testo/carta AA verificato per ogni `theme.json` (lo script `validate.ts` segnala le palette che non passano).

---

## 11. Budget di performance

| Metrica | Target |
|---|---|
| FPS | 60 su iPhone 12 / Pixel 6; mai sotto 45 |
| Draw call per pagina | < 80 (instancing e merge dei pannelli statici) |
| JS iniziale (gzip) | < 350 KB, Three incluso |
| Copertina interattiva | < 2,5 s su 4G |
| Pixel ratio | massimo 2 su mobile |
| Memoria | sono vive solo la pagina corrente e le due adiacenti; le altre vengono smontate |

Rilevamento del livello della GPU (`detect-gpu` o euristica) con tre profili qualitÃ : ombre, profonditÃ  di campo, risoluzione.

---

## 12. Skill che Claude Code deve usare

**GiÃ  disponibili, da usare**
- `frontend-design`: direzione visiva, tipografia, scelte non generiche.
- `web-animation-design`: easing, durate, molle, reduced motion.
- `emil-design-engineering` e `make-interfaces-feel-better`: rifinitura di micro-interazioni e gesti touch.
- `audit-suite:audit-as-a11y-eng`: audit accessibilitÃ  a fine di ogni fase.
- `audit-suite:audit-as-perf-eng`: audit prestazioni prima del deploy.

**Da installare (proposte in questa sessione)**
- `paper-popup-3d`: tecnica di costruzione della carta 3D in Three.js (rig, cerniere, shader carta, prestazioni mobile).
- `trip-popup-generator`: da meta + date a `trip.json` + `theme.json` validi.

---

## 13. Fasi e criteri di accettazione

**Fase 0 â€” Fondamenta**
Scaffold Vite+TS, schema JSON, validazione, viaggio di esempio (`trips/demo/`) generato con `trip-popup-generator`.
âœ… `npm run validate` passa; `npm run dev` mostra un canvas con il tavolo.

**Fase 1 â€” Il libro**
Copertina trascinabile, sfoglio pagine con il gesto, orientamento mobile e desktop, materiale carta.
âœ… Sfoglio fluido a 60 fps su telefono reale; la copertina richiude sotto soglia.

**Fase 2 â€” Pop-up**
Rig degli archetipi (le 4 meccaniche di piega), i 13 archetipi, sollevamento legato all'angolo Î¸, sentiero e tappe dal JSON.
âœ… Lo stesso motore rende `demo` con due `theme.json` diversi, senza toccare il codice.

**Fase 3 â€” Meccaniche e dettaglio**
Flip della tappa con il cartoncino di dettaglio, linguetta piano B, volvella, aletta, tasca, segnalibro, risguardo con mappa.
âœ… Ogni meccanica funziona sia a gesti sia con tastiera e tap.

**Fase 4 â€” Servizi**
Meteo con forecast e medie storiche, cache, regola piano B, modalitÃ  In viaggio, deep link Mappe.
âœ… Forzando la data di sistema dentro il viaggio, il libro apre su "oggi" con la prossima tappa giusta.

**Fase 5 â€” PWA, accessibilitÃ , deploy**
Offline, manifest per viaggio, specchio DOM, fallback 2D, GitHub Pages.
âœ… In modalitÃ  aereo il libro si apre completo; Lighthouse PWA verde; audit a11y e perf senza criticitÃ  bloccanti.

**Fase 6 â€” Polish**
Suoni opzionali, profili qualitÃ  per GPU, giroscopio, rifinitura dei tempi di animazione.

---

## 14. Fuori scope v1
- ModalitÃ  Ricordo (v2, schema giÃ  pronto).
- Modifica collaborativa e qualsiasi backend.
- Editor dentro il libro.
- Calcolo dei percorsi a runtime.

---

## 15. Prompt di avvio per Claude Code

```
Leggi HANDOFF.md per intero. Carica le skill paper-popup-3d, frontend-design e
web-animation-design. Esegui la Fase 0 e la Fase 1. Usa trip-popup-generator per
creare trips/demo con una cittÃ  europea a tua scelta, 4 giorni. Fermati alla fine
della Fase 1 e mandami un link di anteprima e un video o GIF dello sfoglio su
viewport mobile.
```

**Per ogni nuovo viaggio:**
```
Usa trip-popup-generator: meta <cittÃ >, date <dalâ€“al>, stile <lento/intenso>,
interessi <...>, base <hotel o zona>. Crea trips/<slug>, valida, fai il deploy e
dammi il link.
```

