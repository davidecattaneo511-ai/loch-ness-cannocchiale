import * as THREE from './vendor/three.module.min.js';

// Gestore volatili 3D (gabbiani notturni) che passano occasionalmente attorno al peschereccio
export class NightBirdsSystem {
  constructor(scene, onCry) {
    this.scene = scene;
    this.onCry = onCry || (() => {});
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.fogDensity = 0.05;
    this.birds = [];
    this.nextFlockTime = 3.2; // primo passaggio breve dopo l'apertura
    this.lastTime = 0;

    this._createMaterials();
  }

  _createMaterials() {
    this.bodyMat = new THREE.MeshBasicMaterial({
      color: 0x3b495c,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide
    });
    this.wingMat = new THREE.MeshBasicMaterial({
      color: 0x52647a,
      transparent: true,
      opacity: 0.90,
      side: THREE.DoubleSide
    });
  }

  _buildGullMesh() {
    const root = new THREE.Group();

    // Corpo slanciato lungo l'asse Z (+Z avanti)
    const bodyGeo = new THREE.ConeGeometry(0.08, 0.56, 6);
    bodyGeo.rotateX(Math.PI / 2);
    const body = new THREE.Mesh(bodyGeo, this.bodyMat.clone());
    root.add(body);

    // Coda aperta a ventaglio dietro (-Z)
    const tailGeo = new THREE.BufferGeometry();
    const tailVerts = new Float32Array([
      0, 0, -0.18,
      -0.14, 0.01, -0.42,
      0.14, 0.01, -0.42
    ]);
    tailGeo.setAttribute('position', new THREE.BufferAttribute(tailVerts, 3));
    const tail = new THREE.Mesh(tailGeo, this.bodyMat.clone());
    root.add(tail);

    // Ala sinistra a doppia sezione angolata (tipico profilo a M del gabbiano)
    const leftPivot = new THREE.Group();
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, 0.14,
      -0.46, 0.08, 0.06,
      0, 0, -0.10,

      -0.46, 0.08, 0.06,
      -0.98, -0.02, -0.14,
      -0.36, 0.04, -0.08
    ]), 3));
    const leftWing = new THREE.Mesh(lGeo, this.wingMat.clone());
    leftPivot.add(leftWing);
    root.add(leftPivot);

    // Ala destra simmetrica
    const rightPivot = new THREE.Group();
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0, 0.14,
      0, 0, -0.10,
      0.46, 0.08, 0.06,

      0.46, 0.08, 0.06,
      0.36, 0.04, -0.08,
      0.98, -0.02, -0.14
    ]), 3));
    const rightWing = new THREE.Mesh(rGeo, this.wingMat.clone());
    rightPivot.add(rightWing);
    root.add(rightPivot);

    return { root, leftPivot, rightPivot };
  }

  setFogDensity(density) {
    this.fogDensity = Math.max(0, Math.min(1, density));
  }

  _spawnFlock(nowSec, cameraYawRad) {
    const count = Math.random() < 0.45 ? 1 : (Math.random() < 0.7 ? 2 : 3);

    // Scegli un arco visibile o vicino al campo visivo della barca così l'utente può notarli passare
    const centerAz = cameraYawRad + (Math.random() - 0.5) * 1.9;
    const dirSign = Math.random() < 0.5 ? 1 : -1;
    const startAz = centerAz - dirSign * (0.95 + Math.random() * 0.45);
    const sweepAz = dirSign * (1.9 + Math.random() * 0.8);
    const baseRadius = 17 + Math.random() * 14;
    const baseAlt = 2.4 + Math.random() * 5.2;
    const duration = 7.5 + Math.random() * 4.5;

    for (let i = 0; i < count; i++) {
      const { root, leftPivot, rightPivot } = this._buildGullMesh();
      const scale = 0.72 + Math.random() * 0.32;
      root.scale.setScalar(scale);
      this.group.add(root);

      const delay = i * (0.45 + Math.random() * 0.5);
      const cryDelay = duration * (0.28 + Math.random() * 0.35) + delay;

      this.birds.push({
        root,
        leftPivot,
        rightPivot,
        bornAt: nowSec + delay,
        duration,
        startAz: startAz + (Math.random() - 0.5) * 0.14,
        sweepAz,
        radius: baseRadius + (Math.random() - 0.5) * 3.5,
        alt: baseAlt + (Math.random() - 0.5) * 1.4,
        flapFreq: 5.8 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
        cryAt: nowSec + cryDelay,
        cried: false
      });
    }
  }

  update(nowSec, cameraYawRad) {
    if (nowSec >= this.nextFlockTime && this.birds.length === 0) {
      this._spawnFlock(nowSec, cameraYawRad);
      // Prossimo passaggio tra 10 e 21 secondi
      this.nextFlockTime = nowSec + 10 + Math.random() * 11;
    }

    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      const age = nowSec - b.bornAt;
      if (age < 0) {
        b.root.visible = false;
        continue;
      }

      const progress = age / b.duration;
      if (progress >= 1.0) {
        this.group.remove(b.root);
        b.root.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) obj.material.dispose();
        });
        this.birds.splice(i, 1);
        continue;
      }

      b.root.visible = true;
      const az = b.startAz + b.sweepAz * progress;
      // Piccola variazione di quota naturale e oscillazione di planata
      const bob = Math.sin(progress * Math.PI * 2 + b.phase) * 0.55;
      const r = b.radius - Math.sin(progress * Math.PI) * 2.5;
      const x = Math.sin(az) * r;
      const z = -Math.cos(az) * r;
      const y = b.alt + bob;

      b.root.position.set(x, y, z);

      // Orienta il gabbiano esattamente lungo la tangente di volo (becco avanti)
      const dirSign = Math.sign(b.sweepAz);
      const heading = dirSign * (Math.PI / 2) - az;
      b.root.rotation.set(0, heading, dirSign * -0.18);

      // Battito d'ali alternato a brevi planate realistiche
      const glideCycle = Math.sin(nowSec * 0.75 + b.phase);
      const flapAmp = glideCycle > -0.35 ? 0.52 : 0.06;
      const flap = Math.sin(nowSec * b.flapFreq + b.phase) * flapAmp;
      b.leftPivot.rotation.z = flap;
      b.rightPivot.rotation.z = -flap;

      // Dissolvenza dolce in entrata/uscita e attenuazione nella nebbia fitta
      const edgeFade = Math.sin(Math.min(1, progress) * Math.PI);
      const fogFade = 1.0 - this.fogDensity * 0.78;
      const alpha = Math.max(0.05, Math.min(0.92, edgeFade * 1.45 * fogFade));
      b.root.traverse((obj) => {
        if (obj.material) {
          obj.material.opacity = alpha;
        }
      });

      // Emetti verso da gabbiano una volta durante il passaggio
      if (!b.cried && nowSec >= b.cryAt) {
        b.cried = true;
        const relAz = az - cameraYawRad;
        const pan = Math.sin(relAz);
        const distNorm = Math.min(1, Math.max(0, (r - 14) / 22));
        this.onCry(pan, distNorm);
      }
    }
  }
}
