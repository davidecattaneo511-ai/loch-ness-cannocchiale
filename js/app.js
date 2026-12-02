import { LOCH_NESS_VIEWS } from './views-data.js';
import { GyroScopeController } from './gyro-engine.js';
import { SpottingScopeEngine, MIN_ZOOM, MAX_ZOOM, zoomToFov } from './scope-engine.js';
import { LochAudioEngine } from './audio-engine.js';

const canvas = document.getElementById('scopeCanvas');
const audio = new LochAudioEngine();
const scope = new SpottingScopeEngine(canvas, (pan, distNorm) => {
  audio.playSeagullSequence(pan, distNorm);
});

// Elementi UI
const viewTitleEl = document.getElementById('viewTitle');
const viewCoordsEl = document.getElementById('viewCoords');
const fogLabelEl = document.getElementById('fogLabel');
const fogBarFillEl = document.getElementById('fogBarFill');
const viewDescEl = document.getElementById('viewDesc');
const navDotsEl = document.getElementById('navDots');

const zoomWheelEl = document.getElementById('zoomWheel');
const zoomKnurlingEl = document.getElementById('zoomKnurling');
const zoomReadoutEl = document.getElementById('zoomReadout');
const fovReadoutEl = document.getElementById('fovReadout');

const focusWheelEl = document.getElementById('focusWheel');
const focusKnurlingEl = document.getElementById('focusKnurling');

const telemetryHeadingEl = document.getElementById('telemetryHeading');
const telemetryPitchEl = document.getElementById('telemetryPitch');

const btnAudio = document.getElementById('btnAudio');
const btnGyro = document.getElementById('btnGyro');
const btnCalibrate = document.getElementById('btnCalibrate');
const btnSettings = document.getElementById('btnSettings');
const btnToggleHud = document.getElementById('btnToggleHud');
const btnPrev = document.getElementById('btnPrev');
const btnNext = document.getElementById('btnNext');

const settingsModal = document.getElementById('settingsModal');
const btnCloseSettings = document.getElementById('btnCloseSettings');
const chkSv28 = document.getElementById('chkSv28');
const rngSens = document.getElementById('rngSens');
const sensVal = document.getElementById('sensVal');
const chkInvYaw = document.getElementById('chkInvYaw');
const chkInvPitch = document.getElementById('chkInvPitch');
const chkReticle = document.getElementById('chkReticle');
const chkSway = document.getElementById('chkSway');
const btnCalibCurrent = document.getElementById('btnCalibCurrent');
const btnResetSv28 = document.getElementById('btnResetSv28');
const gyroDiagEl = document.getElementById('gyroDiag');
const toastEl = document.getElementById('toast');

let currentIndex = 0;
let zoomValue = MIN_ZOOM; // 10x .. 75x
let focusValue = 0.0;     // 0 .. 1 (regolato visivamente senza percentuale)
let zoomWheelOffset = 0;
let focusWheelOffset = 0;
let toastTimer = null;

function showToast(msg, ms = 2600) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms);
}

const gyro = new GyroScopeController((info) => {
  const az = ((Math.round(info.yawDeg) % 360) + 360) % 360;
  telemetryHeadingEl.textContent = `AZ ${String(az).padStart(3, '0')}°`;
  telemetryPitchEl.textContent = `EL ${info.pitchDeg >= 0 ? '+' : ''}${info.pitchDeg.toFixed(1)}°`;

  if (info.gyroActive) {
    gyroDiagEl.textContent = `Giroscopio attivo • Pitch sensore: ${info.rawPitchDeg.toFixed(1)}° • Modalità: ${gyro.sv28Mode ? 'SV28 Plus 45°' : 'Standard 0°'}`;
  }
});

// Costruisci pulsanti numerici 1..10 (nessun indicatore sulle scene con elementi nascosti)
LOCH_NESS_VIEWS.forEach((v, idx) => {
  const b = document.createElement('button');
  b.className = 'nav-num';
  b.textContent = String(v.id);
  b.title = `Vista ${v.id}: ${v.title} (Nebbia ${v.fogLevel}/10)`;
  b.addEventListener('click', () => selectView(idx));
  navDotsEl.appendChild(b);
});

function updateZoomUI() {
  const ratio = scope.setZoom(zoomValue);
  gyro.setZoomRatio(ratio);
  const { fov } = zoomToFov(zoomValue);
  zoomReadoutEl.textContent = `${Math.round(zoomValue)}×`;
  fovReadoutEl.textContent = `${Math.round(fov)}°`;
  zoomKnurlingEl.style.transform = `translateY(${((zoomWheelOffset % 18) + 18) % 18 - 9}px)`;
  updateFocusUI();
}

function updateFocusUI() {
  scope.setFocus(focusValue);
  focusKnurlingEl.style.transform = `translateY(${((focusWheelOffset % 18) + 18) % 18 - 9}px)`;
}

async function selectView(idx) {
  currentIndex = ((idx % LOCH_NESS_VIEWS.length) + LOCH_NESS_VIEWS.length) % LOCH_NESS_VIEWS.length;
  const view = LOCH_NESS_VIEWS[currentIndex];

  viewTitleEl.textContent = `${view.id}/10 · ${view.title}`;
  viewCoordsEl.textContent = view.location;
  fogLabelEl.textContent = `${view.fogLevel}/10`;
  fogBarFillEl.style.width = `${view.fogLevel * 10}%`;
  viewDescEl.textContent = view.description;

  const buttons = navDotsEl.querySelectorAll('.nav-num');
  buttons.forEach((b, i) => b.classList.toggle('active', i === currentIndex));

  gyro.setViewOrigin(view.defaultYawDeg, view.defaultPitchDeg);
  await scope.setView(view);

  // Ogni nuova vista parte con zoom al minimo (molto indietro) e fuoco completamente sfocato
  zoomValue = MIN_ZOOM;
  zoomWheelOffset = 0;
  focusValue = view.idealFocus >= 0.5 ? 0.0 : 1.0;
  focusWheelOffset = 0;
  updateZoomUI();

  // Precarica la vista successiva in background
  const nextView = LOCH_NESS_VIEWS[(currentIndex + 1) % LOCH_NESS_VIEWS.length];
  scope.loadTexture(nextView.image).catch(() => {});
}

// Drag sul canvas per guardarsi attorno
let draggingCanvas = false;
let lastX = 0;
let lastY = 0;

canvas.addEventListener('pointerdown', (e) => {
  draggingCanvas = true;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  if (!draggingCanvas) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  const { fov } = zoomToFov(zoomValue);
  gyro.addManualDelta(dx, dy, Math.min(window.innerWidth, window.innerHeight), fov);
});

canvas.addEventListener('pointerup', (e) => {
  draggingCanvas = false;
  if (canvas.hasPointerCapture(e.pointerId)) {
    canvas.releasePointerCapture(e.pointerId);
  }
});

// Scroll rotella mouse sul canvas controlla lo Zoom
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const delta = -Math.sign(e.deltaY) * 3.0;
  zoomValue = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomValue + delta));
  zoomWheelOffset += delta * 2.2;
  updateZoomUI();
}, { passive: false });

function bindRotaryWheel(el, onDelta) {
  let active = false;
  let prevY = 0;

  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    active = true;
    prevY = e.clientY;
    el.setPointerCapture(e.pointerId);
  });

  el.addEventListener('pointermove', (e) => {
    if (!active) return;
    e.stopPropagation();
    const dy = prevY - e.clientY;
    prevY = e.clientY;
    onDelta(dy);
  });

  el.addEventListener('pointerup', (e) => {
    active = false;
    if (el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }
  });

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onDelta(-Math.sign(e.deltaY) * 8);
  }, { passive: false });
}

bindRotaryWheel(zoomWheelEl, (dy) => {
  zoomValue = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomValue + dy * 0.34));
  zoomWheelOffset -= dy;
  updateZoomUI();
});

bindRotaryWheel(focusWheelEl, (dy) => {
  focusValue = Math.max(0, Math.min(1, focusValue + dy * 0.0022));
  focusWheelOffset -= dy;
  updateFocusUI();
});

document.querySelectorAll('.step-mini').forEach((btn) => {
  btn.addEventListener('click', () => {
    const ctrl = btn.dataset.step;
    const dir = Number(btn.dataset.dir);
    if (ctrl === 'zoom') {
      zoomValue = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomValue + dir * 5));
      zoomWheelOffset -= dir * 12;
      updateZoomUI();
    } else {
      focusValue = Math.max(0, Math.min(1, focusValue + dir * 0.012));
      focusWheelOffset -= dir * 8;
      updateFocusUI();
    }
  });
});

btnPrev.addEventListener('click', () => selectView(currentIndex - 1));
btnNext.addEventListener('click', () => selectView(currentIndex + 1));

// Sblocca Web Audio alla prima interazione utente (requisito browser mobile/desktop)
const unlockAudioOnce = () => {
  audio.unlock();
};
window.addEventListener('pointerdown', unlockAudioOnce, { once: true });

btnAudio.addEventListener('click', () => {
  audio.unlock();
  const nextState = !audio.enabled;
  audio.setEnabled(nextState);
  btnAudio.classList.toggle('active', nextState);
  btnAudio.textContent = nextState ? '🔊 Audio' : '🔇 Muto';
  if (nextState) {
    // Piccolo verso di conferma all'attivazione
    audio.playSeagullSequence((Math.random() - 0.5) * 0.6, 0.45);
  }
});

btnGyro.addEventListener('click', async () => {
  if (gyro.gyroEnabled) {
    gyro.disableGyro();
    btnGyro.classList.remove('active');
    gyroDiagEl.textContent = 'Giroscopio disattivato (controllo manuale touch/mouse).';
    showToast('Giroscopio disattivato');
  } else {
    const res = await gyro.enableGyro();
    if (res.ok) {
      btnGyro.classList.add('active');
      showToast(gyro.sv28Mode
        ? 'Giroscopio attivo • Tarato per Svbony SV28 Plus (45°)'
        : 'Giroscopio attivo • Modalità orizzonte 0°');
    } else {
      showToast(res.reason || 'Giroscopio non disponibile');
    }
  }
});

btnCalibrate.addEventListener('click', () => {
  gyro.calibrateHorizon(true);
  showToast('Orizzonte calibrato sulla posizione attuale del treppiedi');
});

btnToggleHud.addEventListener('click', () => {
  document.body.classList.toggle('hud-minimal');
});

btnSettings.addEventListener('click', () => settingsModal.classList.remove('hidden'));
btnCloseSettings.addEventListener('click', () => settingsModal.classList.add('hidden'));
settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) settingsModal.classList.add('hidden');
});

chkSv28.addEventListener('change', () => {
  gyro.setSv28Mode(chkSv28.checked);
  showToast(chkSv28.checked ? 'Offset SV28 Plus 45° attivato' : 'Modalità Standard 0° attivata');
});

rngSens.addEventListener('input', () => {
  gyro.sensitivity = Number(rngSens.value);
  sensVal.textContent = `${gyro.sensitivity.toFixed(1)}×`;
});

chkInvYaw.addEventListener('change', () => { gyro.invertYaw = chkInvYaw.checked; });
chkInvPitch.addEventListener('change', () => { gyro.invertPitch = chkInvPitch.checked; });
chkReticle.addEventListener('change', () => scope.setReticle(chkReticle.checked));
chkSway.addEventListener('change', () => scope.setSway(chkSway.checked));

btnCalibCurrent.addEventListener('click', () => {
  gyro.calibrateHorizon(true);
  showToast('Posizione attuale impostata come orizzonte (0°)');
});

btnResetSv28.addEventListener('click', () => {
  chkSv28.checked = true;
  gyro.resetSv28Theoretical();
  showToast('Ripristinata taratura teorica Svbony SV28 Plus (45°)');
});

window.addEventListener('resize', () => scope.resize());

const startTs = performance.now();
function animate(now) {
  const t = (now - startTs) * 0.001;
  gyro.step();
  scope.render(gyro.yaw, gyro.pitch, t);
  requestAnimationFrame(animate);
}

updateZoomUI();
selectView(0);
requestAnimationFrame(animate);
