// Motore giroscopico calibrato per smartphone montato su oculare a 45°
// Svbony SV28 Plus (25-75x70mm) su treppiedi + fallback drag mouse/touch

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function wrapAngleRad(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class GyroScopeController {
  constructor(onUpdate) {
    this.onUpdate = onUpdate || (() => {});

    // Stato attuale della visuale (radianti)
    this.yaw = 0;
    this.pitch = 0;
    this.targetYaw = 0;
    this.targetPitch = 0;

    // Offset manuale trascinamento (mouse / touch)
    this.manualYaw = 0;
    this.manualPitch = 0;

    // Stato giroscopio
    this.gyroEnabled = false;
    this.gyroSupported = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
    this.hasGyroData = false;

    // Modalità Svbony SV28 Plus: oculare inclinato a 45°
    // Quando lo smartphone è appoggiato all'oculare a 45°, la fotocamera posteriore (-Z)
    // punta verso il basso di -45° quando il corpo del cannocchiale punta all'orizzonte (0°).
    this.sv28Mode = true;
    this.sensitivity = 1.0;
    this.invertYaw = false;
    this.invertPitch = false;

    // Riferimento di calibrazione dal sensore
    this.rawYaw = 0;
    this.rawPitch = -45 * DEG2RAD;
    this.zeroYaw = 0;
    this.zeroPitch = -45 * DEG2RAD;
    this.calibratedOnce = false;

    // Fattore di smorzamento dinamico (aumenta con lo zoom per stabilità sul treppiedi)
    this.zoomRatio = 0; // 0 = 25x, 1 = 75x

    this._onDeviceOrientation = this._onDeviceOrientation.bind(this);
  }

  setZoomRatio(ratio) {
    this.zoomRatio = clamp(ratio, 0, 1);
  }

  setViewOrigin(yawDeg, pitchDeg = 0) {
    this.manualYaw = yawDeg * DEG2RAD;
    this.manualPitch = clamp(pitchDeg * DEG2RAD, -1.2, 1.2);
    if (!this.gyroEnabled) {
      this.targetYaw = this.manualYaw;
      this.targetPitch = this.manualPitch;
      this.yaw = this.manualYaw;
      this.pitch = this.manualPitch;
    } else {
      // Mantiene il puntamento relativo al giroscopio ma sposta lo zero della vista
      this.calibrateHorizon(true);
    }
  }

  setSv28Mode(enabled) {
    this.sv28Mode = !!enabled;
    if (!this.hasGyroData) return;
    if (!this.calibratedOnce) {
      this.zeroPitch = this.sv28Mode ? -45 * DEG2RAD : 0;
    }
  }

  async enableGyro() {
    if (!this.gyroSupported) {
      return { ok: false, reason: 'Sensore giroscopio non rilevato su questo dispositivo.' };
    }

    // iOS 13+ richiede permesso esplicito da user gesture
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const res = await DeviceOrientationEvent.requestPermission();
        if (res !== 'granted') {
          return { ok: false, reason: 'Permesso giroscopio negato dall\'utente.' };
        }
      } catch (err) {
        return { ok: false, reason: 'Errore richiesta permesso: ' + (err?.message || err) };
      }
    }

    window.addEventListener('deviceorientation', this._onDeviceOrientation, true);
    this.gyroEnabled = true;
    this.calibratedOnce = false;
    return { ok: true };
  }

  disableGyro() {
    window.removeEventListener('deviceorientation', this._onDeviceOrientation, true);
    this.gyroEnabled = false;
    this.manualYaw = this.yaw;
    this.manualPitch = this.pitch;
  }

  // Calibra la posizione fisica attuale come orizzonte centrale della vista corrente
  calibrateHorizon(preserveManual = false) {
    if (!this.hasGyroData) {
      this.zeroYaw = 0;
      this.zeroPitch = this.sv28Mode ? -45 * DEG2RAD : 0;
      return;
    }
    this.zeroYaw = this.rawYaw;
    this.zeroPitch = this.rawPitch;
    this.calibratedOnce = true;
    if (!preserveManual) {
      this.manualYaw = this.yaw;
      this.manualPitch = 0;
    }
  }

  // Ripristina la taratura teorica SV28 Plus (45° angolato) centrando lo yaw attuale
  resetSv28Theoretical() {
    this.sv28Mode = true;
    this.zeroYaw = this.hasGyroData ? this.rawYaw : 0;
    this.zeroPitch = -45 * DEG2RAD;
    this.calibratedOnce = false;
  }

  _onDeviceOrientation(ev) {
    if (ev.alpha === null || ev.beta === null || ev.gamma === null) return;

    const a = ev.alpha * DEG2RAD;
    const b = ev.beta * DEG2RAD;
    const g = ev.gamma * DEG2RAD;

    const cz = Math.cos(a), sz = Math.sin(a);
    const cx = Math.cos(b), sx = Math.sin(b);
    const cy = Math.cos(g), sy = Math.sin(g);

    // Vettore fotocamera posteriore (0, 0, -1) trasformato nel frame ENU terrestre
    // R = Rz(alpha) * Rx(beta) * Ry(gamma)
    // Invariante a rotazione portrait/landscape dello smartphone nel morsetto dell'oculare!
    const xw = -cz * sy - sz * cy * sx;
    const yw = -sz * sy + cz * cy * sx;
    const zw = -cy * cx;

    const horizLen = Math.hypot(xw, yw);
    // Evita salti singolari solo se il telefono punta esattamente allo zenit/nadir puro
    if (horizLen > 0.04) {
      this.rawYaw = Math.atan2(xw, yw);
    }
    this.rawPitch = Math.asin(clamp(zw, -1, 1));

    if (!this.hasGyroData) {
      this.hasGyroData = true;
      this.zeroYaw = this.rawYaw;
      this.zeroPitch = this.sv28Mode ? -45 * DEG2RAD : this.rawPitch;
    }
  }

  addManualDelta(dxPixels, dyPixels, viewportSize, currentFovDeg) {
    // Sensibilità proporzionale al FOV corrente (a 75x muove con precisione fine)
    const radPerPx = (currentFovDeg * DEG2RAD) / Math.max(240, viewportSize);
    this.manualYaw -= dxPixels * radPerPx;
    this.manualPitch = clamp(this.manualPitch + dyPixels * radPerPx, -1.22, 1.22);
  }

  step() {
    if (this.gyroEnabled && this.hasGyroData) {
      let dYaw = wrapAngleRad(this.rawYaw - this.zeroYaw) * this.sensitivity;
      let dPitch = (this.rawPitch - this.zeroPitch) * this.sensitivity;

      if (this.invertYaw) dYaw = -dYaw;
      if (this.invertPitch) dPitch = -dPitch;

      this.targetYaw = this.manualYaw + dYaw;
      this.targetPitch = clamp(this.manualPitch + dPitch, -1.22, 1.22);
    } else {
      this.targetYaw = this.manualYaw;
      this.targetPitch = this.manualPitch;
    }

    // Smoothing adattivo: più fermo ad alti ingrandimenti (75x) per compensare micro-vibrazioni
    const alpha = this.gyroEnabled
      ? (0.22 - this.zoomRatio * 0.11) // 0.22 a 25x -> 0.11 a 75x
      : 0.35;

    const diffYaw = wrapAngleRad(this.targetYaw - this.yaw);
    this.yaw = wrapAngleRad(this.yaw + diffYaw * alpha);
    this.pitch += (this.targetPitch - this.pitch) * alpha;

    const info = {
      yawDeg: this.yaw * RAD2DEG,
      pitchDeg: this.pitch * RAD2DEG,
      rawPitchDeg: this.rawPitch * RAD2DEG,
      gyroActive: this.gyroEnabled && this.hasGyroData
    };
    this.onUpdate(info);
    return info;
  }
}
