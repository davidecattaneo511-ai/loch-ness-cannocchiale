import * as THREE from './vendor/three.module.min.js';
import { NightBirdsSystem } from './birds-engine.js';

const PANO_VERT = /* glsl */ `
  varying vec3 vLocalDir;
  void main() {
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PANO_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vLocalDir;

  uniform sampler2D uTex;
  uniform sampler2D uPrevTex;
  uniform float uMix;
  uniform float uTime;
  uniform float uFogDensity;

  const float PI = 3.141592653589793;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  vec3 sampleSeamlessEquirect(sampler2D tex, float u, float vGL) {
    // Le texture 4K sono 2:1 equirettangolari vere -> mappatura diretta 1:1
    float vc = clamp(vGL, 0.001, 0.999);
    vec3 col = texture2D(tex, vec2(u, vc)).rgb;

    // Cross-fade morbido sulla giunzione 0 / 1 (fascia di 2.5%)
    float seamBand = 0.025;
    float distSeam = min(u, 1.0 - u);
    if (distSeam < seamBand) {
      float t = 0.5 * (1.0 - distSeam / seamBand);
      vec3 colOther = texture2D(tex, vec2(fract(u + (u < 0.5 ? -2.0 * distSeam - 0.001 : 2.0 * distSeam + 0.001)), vc)).rgb;
      col = mix(col, colOther, t);
    }

    // Attenuazione dolce ai poli (zenit cielo scuro vGL->1, nadir ponte scuro vGL->0)
    if (vGL > 0.94) {
      col *= smoothstep(1.0, 0.94, vGL) * 0.45 + 0.55;
    } else if (vGL < 0.06) {
      col *= smoothstep(0.0, 0.06, vGL) * 0.4 + 0.6;
    }
    return col;
  }

  void main() {
    vec3 dir = normalize(vLocalDir);
    float lon = atan(dir.x, -dir.z); // -PI..PI
    float lat = asin(clamp(dir.y, -1.0, 1.0)); // -PI/2..PI/2

    float u = fract(lon / (2.0 * PI) + 0.5);
    float vGL = 0.5 + lat / PI; // 1.0 = zenit (alto), 0.0 = nadir (basso)

    vec3 col = sampleSeamlessEquirect(uTex, u, vGL);
    if (uMix < 0.999) {
      vec3 prevCol = sampleSeamlessEquirect(uPrevTex, u, vGL);
      col = mix(prevCol, col, uMix);
    }

    // Nebbia notturna animata progressiva lungo l'orizzonte (più densa andando verso la vista 10)
    float horizonDist = abs(lat); // 0 all'orizzonte
    float mistBand = exp(-horizonDist * horizonDist * 26.0);
    // Riduce l'effetto nebbia sul ponte in basso (lat < -0.26) per mantenere nitide le lanterne vicine
    float deckMask = smoothstep(-0.18, -0.38, lat);
    float wave1 = fbm(vec2(u * 10.0 + uTime * 0.015, lat * 14.0 + uTime * 0.006));
    float wave2 = fbm(vec2(u * 18.0 - uTime * 0.022, lat * 22.0));
    float mistPattern = clamp((wave1 * 0.65 + wave2 * 0.35 - 0.22) * 1.4, 0.0, 1.0);

    float mistAlpha = mistBand * (1.0 - deckMask * 0.85) * mistPattern * (uFogDensity * 0.48);
    vec3 mistColor = vec3(0.24, 0.31, 0.39); // Grigio-blu lunare scozzese
    col = mix(col, mistColor, clamp(mistAlpha, 0.0, 0.72));

    gl_FragColor = vec4(col, 1.0);
  }
`;

const LENS_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const LENS_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uSceneTex;
  uniform vec2 uResolution;
  uniform float uBlurAmount;     // 0.0 (fuoco perfetto) -> 1.0 (sfocato)
  uniform float uZoomRatio;      // 0.0 (25x) -> 1.0 (75x)
  uniform float uEyepieceRadius; // Raggio cerchio oculare normalizzato sull'asse minore
  uniform float uReticleAlpha;   // Opacità reticolo ottico opzionale
  uniform float uTime;

  const float GOLDEN_ANGLE = 2.39996323;

  vec3 sampleAberrated(vec2 uv, vec2 radialDir, float rNorm) {
    float ca = (0.0012 + uZoomRatio * 0.0018) * pow(rNorm, 1.8);
    float r = texture2D(uSceneTex, clamp(uv + radialDir * ca, 0.001, 0.999)).r;
    float g = texture2D(uSceneTex, clamp(uv, 0.001, 0.999)).g;
    float b = texture2D(uSceneTex, clamp(uv - radialDir * ca, 0.001, 0.999)).b;
    return vec3(r, g, b);
  }

  void main() {
    float aspect = uResolution.x / max(1.0, uResolution.y);
    vec2 centered = vUv - 0.5;
    vec2 p = vec2(centered.x * aspect, centered.y);
    float dist = length(p);

    // Tutto ciò che è fuori dall'oculare è nero assoluto (#000)
    if (dist > uEyepieceRadius * 1.015) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }

    float rNorm = clamp(dist / uEyepieceRadius, 0.0, 1.0);
    vec2 radialDir = dist > 0.0001 ? p / dist : vec2(0.0);

    // Leggera distorsione ottica a barilotto dell'oculare SV28 Plus
    float barrel = 1.0 + 0.055 * rNorm * rNorm;
    vec2 pDist = p * barrel;
    vec2 uvDist = vec2(pDist.x / aspect, pDist.y) + 0.5;

    // Sfocatura ottica (Bokeh circolare Vogel-disk) oppure Unsharp Mask quando perfettamente a fuoco
    vec3 col = vec3(0.0);
    if (uBlurAmount < 0.004) {
      vec3 center = sampleAberrated(uvDist, radialDir, rNorm);
      vec2 stepPx = 1.15 / uResolution;
      vec3 blur4 = (
        texture2D(uSceneTex, clamp(uvDist + vec2(stepPx.x, 0.0), 0.001, 0.999)).rgb +
        texture2D(uSceneTex, clamp(uvDist - vec2(stepPx.x, 0.0), 0.001, 0.999)).rgb +
        texture2D(uSceneTex, clamp(uvDist + vec2(0.0, stepPx.y), 0.001, 0.999)).rgb +
        texture2D(uSceneTex, clamp(uvDist - vec2(0.0, stepPx.y), 0.001, 0.999)).rgb
      ) * 0.25;
      // Nitidezza ottica cristallina (soprattutto ad alti ingrandimenti)
      float sharpGain = 0.42 + uZoomRatio * 0.35;
      col = clamp(center + (center - blur4) * sharpGain, 0.0, 1.0);
    } else {
      float radiusPx = uBlurAmount * (18.0 + uZoomRatio * 10.0);
      vec2 texel = radiusPx / uResolution;
      float totalWeight = 0.0;
      for (int i = 0; i < 16; i++) {
        float fi = float(i);
        float rStep = sqrt((fi + 0.5) / 16.0);
        float theta = fi * GOLDEN_ANGLE;
        vec2 offset = vec2(cos(theta), sin(theta)) * rStep * texel;
        vec2 sUv = clamp(uvDist + offset, 0.001, 0.999);
        vec3 s = sampleAberrated(sUv, radialDir, rNorm);
        // Leggero peso bokeh per alte luci (lanterne/stelle)
        float luma = dot(s, vec3(0.299, 0.587, 0.114));
        float w = 1.0 + smoothstep(0.55, 0.95, luma) * uBlurAmount * 0.9;
        col += s * w;
        totalWeight += w;
      }
      col /= max(0.001, totalWeight);
    }

    // Calo pupilla d'uscita ad alti ingrandimenti (75x leggermente più scuro e contrastato di 25x)
    float exitPupilDim = 1.0 - uZoomRatio * 0.16;
    col *= exitPupilDim;

    // Vignettatura ottica progressiva verso il bordo dell'oculare
    float vig = 1.0 - smoothstep(0.62, 1.0, rNorm) * (0.48 + uZoomRatio * 0.18);
    col *= vig;

    // Bordo netto ma naturale dello stop di campo dell'oculare (circonferenza nera)
    float fieldStop = 1.0 - smoothstep(0.978, 1.004, rNorm);
    col *= fieldStop;

    // Reticolo ottico minimalista opzionale (illuminazione calda tenue)
    if (uReticleAlpha > 0.01) {
      float crossH = step(abs(p.y), 0.0012) * step(0.018, abs(p.x)) * step(abs(p.x), 0.11);
      float crossV = step(abs(p.x), 0.0012) * step(0.018, abs(p.y)) * step(abs(p.y), 0.11);
      float centerRing = smoothstep(0.0022, 0.0, abs(dist - 0.022));
      float ret = max(max(crossH, crossV), centerRing * 0.6) * fieldStop;
      col = mix(col, vec3(0.88, 0.66, 0.32), ret * uReticleAlpha * 0.65);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const MIN_ZOOM = 10;
export const MAX_ZOOM = 75;
export const MAX_FOV = 74;
export const MIN_FOV = 10;

export function zoomToFov(magnification) {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, magnification));
  const ratio = (clamped - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM);
  // Curva logaritmica/esponenziale per resa naturale tra grandangolo (74°) e tele spinto (10°)
  const fov = MAX_FOV * Math.pow(MIN_FOV / MAX_FOV, ratio);
  return { clamped, ratio, fov };
}

export class SpottingScopeEngine {
  constructor(canvas, onBirdCry) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    // Camera e scena 3D (interno sfera 360)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
    this.camera.rotation.order = 'YXZ';

    // Target offscreen per applicare sfocatura Focus + maschera circolare oculare
    this.sceneRT = new THREE.WebGLRenderTarget(1024, 1024, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat
    });

    this.texLoader = new THREE.TextureLoader();
    this.textureCache = new Map();

    // Sfera panoramica
    const geo = new THREE.SphereGeometry(50, 72, 48);
    this.panoUniforms = {
      uTex: { value: null },
      uPrevTex: { value: null },
      uMix: { value: 1.0 },
      uTime: { value: 0 },
      uFogDensity: { value: 0.05 }
    };
    const panoMat = new THREE.ShaderMaterial({
      vertexShader: PANO_VERT,
      fragmentShader: PANO_FRAG,
      uniforms: this.panoUniforms,
      side: THREE.BackSide,
      depthWrite: false
    });
    this.sphere = new THREE.Mesh(geo, panoMat);
    this.scene.add(this.sphere);

    // Particelle atmosferiche sottili (pulviscolo magico / bruma notturna)
    this._createMistParticles();

    // Volatili notturni (gabbiani) che passano occasionalmente attorno alla barca
    this.birds = new NightBirdsSystem(this.scene, onBirdCry);

    // Scena post-processing oculare
    this.lensScene = new THREE.Scene();
    this.lensCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.lensUniforms = {
      uSceneTex: { value: this.sceneRT.texture },
      uResolution: { value: new THREE.Vector2(800, 600) },
      uBlurAmount: { value: 0.0 },
      uZoomRatio: { value: 0.0 },
      uEyepieceRadius: { value: 0.44 },
      uReticleAlpha: { value: 0.25 },
      uTime: { value: 0 }
    };
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const lensMat = new THREE.ShaderMaterial({
      vertexShader: LENS_VERT,
      fragmentShader: LENS_FRAG,
      uniforms: this.lensUniforms,
      depthTest: false,
      depthWrite: false
    });
    this.lensQuad = new THREE.Mesh(quadGeo, lensMat);
    this.lensScene.add(this.lensQuad);

    // Parametri ottici (zoom da molto ampio 10x/74° fino a 75x/10°)
    this.zoomMagnification = MIN_ZOOM; // 10..75
    this.focusKnob = 0.0;              // 0..1
    this.idealFocus = 0.72;            // 0..1 dipende dalla vista
    this.swayEnabled = true;

    this.resize();
  }

  _createMistParticles() {
    const count = 160;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const r = 12 + Math.random() * 24;
      const y = (Math.random() - 0.45) * 10;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * r;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0x9bb8d4,
      size: 0.16,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.particles = new THREE.Points(pGeo, pMat);
    this.scene.add(this.particles);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();

    const rtW = Math.max(256, Math.floor(w * dpr));
    const rtH = Math.max(256, Math.floor(h * dpr));
    this.sceneRT.setSize(rtW, rtH);
    this.lensUniforms.uResolution.value.set(rtW, rtH);

    // Dimensione cerchio oculare proporzionata al lato minore dello schermo
    const minSide = Math.min(w, h);
    const maxSide = Math.max(w, h);
    // In uv normalizzate su asse verticale, R = 0.44 se portrait o landscape
    const aspect = w / Math.max(1, h);
    this.lensUniforms.uEyepieceRadius.value = aspect < 1.0 ? aspect * 0.44 : 0.43;
  }

  loadTexture(url) {
    if (this.textureCache.has(url)) {
      return Promise.resolve(this.textureCache.get(url));
    }
    return new Promise((resolve, reject) => {
      this.texLoader.load(
        url,
        (tex) => {
          tex.colorSpace = THREE.NoColorSpace;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = true;
          tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
          this.textureCache.set(url, tex);
          resolve(tex);
        },
        undefined,
        reject
      );
    });
  }

  async setView(viewObj, onLoaded) {
    const prevTex = this.panoUniforms.uTex.value;
    const tex = await this.loadTexture(viewObj.image);

    if (prevTex && prevTex !== tex) {
      this.panoUniforms.uPrevTex.value = prevTex;
      this.panoUniforms.uTex.value = tex;
      this.panoUniforms.uMix.value = 0.0;
    } else {
      this.panoUniforms.uPrevTex.value = tex;
      this.panoUniforms.uTex.value = tex;
      this.panoUniforms.uMix.value = 1.0;
    }

    this.panoUniforms.uFogDensity.value = viewObj.fogDensity;
    this.idealFocus = viewObj.idealFocus;
    this.particles.material.opacity = 0.05 + viewObj.fogDensity * 0.24;
    this.birds.setFogDensity(viewObj.fogDensity);

    if (onLoaded) onLoaded();
  }

  setZoom(magnification) {
    const { clamped, ratio, fov } = zoomToFov(magnification);
    this.zoomMagnification = clamped;
    this.lensUniforms.uZoomRatio.value = ratio;

    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    return ratio;
  }

  setFocus(val) {
    this.focusKnob = Math.max(0, Math.min(1, val));
  }

  setReticle(enabled) {
    this.lensUniforms.uReticleAlpha.value = enabled ? 0.45 : 0.0;
  }

  setSway(enabled) {
    this.swayEnabled = !!enabled;
  }

  getFocusSharpness() {
    // Piano focale strettissimo e sensibile allo zoom: molto difficile da centrare con precisione
    const zoomRatio = (this.zoomMagnification - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM);
    const effectiveIdeal = Math.max(0.06, Math.min(0.94, this.idealFocus + (zoomRatio - 0.35) * 0.14));
    const diff = Math.abs(this.focusKnob - effectiveIdeal);
    // Zona nitida minuscola (±0.8% a 10x, appena ±0.35% a 75x) e decadimento rapido
    const tolerance = 0.008 - zoomRatio * 0.0045;
    const raw = Math.max(0, (diff - tolerance) / 0.11);
    const blur = Math.min(1.0, Math.pow(raw, 0.72));
    return { blur, sharpness: 1 - blur, effectiveIdeal };
  }

  render(yawRad, pitchRad, timeSec) {
    this.panoUniforms.uTime.value = timeSec;
    this.lensUniforms.uTime.value = timeSec;

    if (this.panoUniforms.uMix.value < 1.0) {
      this.panoUniforms.uMix.value = Math.min(1.0, this.panoUniforms.uMix.value + 0.06);
    }

    const { blur } = this.getFocusSharpness();
    this.lensUniforms.uBlurAmount.value = blur;

    // Leggero rollio da peschereccio sulle onde del Loch Ness
    let swayPitch = 0;
    let swayRoll = 0;
    if (this.swayEnabled) {
      swayPitch = Math.sin(timeSec * 0.75) * 0.0055 + Math.sin(timeSec * 1.3) * 0.0025;
      swayRoll = Math.cos(timeSec * 0.58) * 0.007;
    }

    this.camera.rotation.y = -yawRad;
    this.camera.rotation.x = pitchRad + swayPitch;
    this.camera.rotation.z = swayRoll;

    this.particles.rotation.y = timeSec * 0.012;
    this.birds.update(timeSec, yawRad);

    // Pass 1: render scena 360 su RenderTarget offscreen
    this.renderer.setRenderTarget(this.sceneRT);
    this.renderer.render(this.scene, this.camera);

    // Pass 2: render oculare circolare + focus blur + nero attorno
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.lensScene, this.lensCamera);
  }
}
