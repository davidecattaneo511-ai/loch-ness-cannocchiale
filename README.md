# Cannocchiale Magico sul Loch Ness (360° Night Simulation)

Simulazione WebGL interattiva di un cannocchiale **Svbony SV28 Plus (25–75×70mm)** montato su un peschereccio magico nell'universo di Harry Potter che naviga di notte sul **Loch Ness**, tra nebbia progressiva e avvistamenti misteriosi.

## Caratteristiche Principali

- **Visuale circolare da oculare** circondata dal nero puro (`#000`), con distorsione ottica a barilotto, vignettatura, leggera aberrazione cromatica laterale e reticolo ottico attivabile.
- **10 Posizioni a 360° lungo il Loch Ness**: dalla partenza riparata nella baia di Urquhart fino al centro del lago nella nebbia più fitta (`1/10 → 10/10`), con atmosfere ispirate alle posizioni reali su Google Maps Street View e barca turistica sostituita da un peschereccio magico in legno con lanterne incantate.
- **Avvistamenti misteriosi lungo il percorso**: esplorando a 360° e regolando zoom e messa a fuoco manuale, potresti scorgere dettagli nascosti nella notte (rovine sul promontorio, presenze sulle torri, sagome nell'acqua, creature luminescenti o luci lontane oltre la nebbia).
- **Rotella Zoom (`25×–75×`)** e **Rotella Fuoco** (senza indicatori numerici di aiuto: la nitidezza si regola a occhio come su un vero cannocchiale).
- **Volatili notturni e versi da gabbiano**: gabbiani 3D animati passano occasionalmente attorno al peschereccio nella nebbia, accompagnati da versi sintetizzati in Web Audio API con spazializzazione stereo e leggero eco sull'acqua.
- **Giroscopio tarato per Svbony SV28 Plus (oculare angolato a 45° su treppiedi)**: calcola il vettore della fotocamera posteriore nel sistema ENU terrestre (invariante all'orientamento portrait/landscape nel morsetto), applica l'offset teorico di `45°` del prisma e include smorzamento adattivo ad alti ingrandimenti (`75×`) + calibrazione istantanea dell'orizzonte.

## Come pubblicarlo su GitHub Pages

1. Carica l'intero contenuto della cartella su un repository GitHub.
2. Vai su **Settings → Pages** e seleziona il branch `main` (cartella `/root`).
3. Apri l'URL **HTTPS** risultante sullo smartphone (HTTPS è obbligatorio su iOS/Android per l'accesso al giroscopio `DeviceOrientationEvent`).
4. Fissa lo smartphone all'oculare dello **Svbony SV28 Plus** sul treppiedi, tocca **Giroscopio**, punta l'orizzonte e premi **⌖ Calibra**.

> Su desktop o senza sensori, puoi esplorare tutte le viste trascinando con mouse/touch e regolando **Zoom**, **Fuoco** e **Navigazione 1–10**.
