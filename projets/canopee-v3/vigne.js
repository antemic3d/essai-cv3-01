// Vigne paramétrique — Canopée V3 (ANTEMIC).
// Les pieds et le feuillage d'origine gardent leur forme. Quand la hauteur ou la largeur augmente,
// des rameaux et des feuilles s'ajoutent : rien n'est étiré. Tirage aléatoire fixe : la vigne est
// toujours la même pour une configuration donnée.
//
// Réglages (config.gamme.vigne) : rameauxHauts et rameauxCotes (nombre), feuille (m), ecartNoeuds (m).
const BASE = 1.13;            // hauteur (m) à partir de laquelle le feuillage d'origine s'éclaircit
const doux = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
function tirage(g) { return () => { g |= 0; g = (g + 0x6D2B79F5) | 0; let t = Math.imul(g ^ (g >>> 15), 1 | g); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** mats : { bois, rameau, feuilles: [a, b] } ; haussesMax : hausse maximale (m) prévue par le catalogue. */
export function creerVigne({ THREE, scene, mats, teintes = new Map(), hausseMax, reglages = {} }) {
  const R = { rameauxHauts: 104, rameauxCotes: 208, feuille: 0.105, ecartNoeuds: 0.05, ...reglages };
  const alea = tirage(20261225), entre = (a, b) => a + (b - a) * alea();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const ANNEAUX = 9, COTES = 5;
  // les matières d'origine lisent une couleur par sommet : on leur donne la moyenne de celle du modèle
  const teinter = (g, mat) => {
    if (!mat.vertexColors) return g;
    const c = teintes.get(mat) ?? [1, 1, 1], n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) a[i] = c[i % 3];
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };

  // ---- rameaux --------------------------------------------------------------
  const rameaux = [];
  function rameau(type, pts, r0, r1, bois = false) {
    const courbe = new THREE.CatmullRomCurve3(pts), L = courbe.getLength();
    const p = courbe.getSpacedPoints(ANNEAUX - 1);
    const s = { type, bois, p, L, r0, r1, x: pts[0].x, y0: pts[0].y, y1: pts[pts.length - 1].y, f: entre(0.86, 1.14), t: -1 };
    rameaux.push(s);
    return s;
  }
  const horsModule = (x) => Math.abs(x) > 0.27;    // le boîtier et la toile repliée passent au centre
  // charpente : branches de bois qui prolongent les pieds existants
  for (const x of [-2.0, -0.68, 0.87, 2.28]) {
    for (const d of [-0.34, -0.12, 0.13, 0.36]) {
      const x0 = x + d + entre(-0.05, 0.05), z = entre(-0.1, 0.1), h = BASE + hausseMax * 0.82;
      if (!horsModule(x0)) continue;
      rameau('haut', [V(x0, 0.95, z), V(x0 + entre(-0.05, 0.05), 0.95 + (h - 0.95) * 0.35, z + entre(-0.05, 0.05)), V(x0 + entre(-0.09, 0.09), 0.95 + (h - 0.95) * 0.7, z + entre(-0.07, 0.07)), V(x0 + entre(-0.12, 0.12), h, z + entre(-0.08, 0.08))], 0.011, 0.005, true);
    }
  }
  // hauteur : rameaux palissés, répartis régulièrement puis légèrement décalés
  for (let i = 0; i < R.rameauxHauts; i++) {
    const x = -2.95 + 5.9 * ((i + alea()) / R.rameauxHauts);
    if (!horsModule(x)) continue;
    const y = entre(0.88, 1.1), z = entre(-0.24, 0.24), fin = BASE + hausseMax * 1.08, zf = z + entre(-0.16, 0.16);
    rameau('haut', [V(x, y, z), V(x + entre(-0.05, 0.05), y + (fin - y) * 0.4, z + (zf - z) * 0.6 + entre(-0.04, 0.04)), V(x + entre(-0.09, 0.09), y + (fin - y) * 0.75, zf), V(x + entre(-0.16, 0.16), fin, zf + entre(-0.08, 0.08))], 0.0042, 0.0016);
  }
  // largeur : rameaux qui sortent du rang, des deux côtés, à toutes les hauteurs
  for (let i = 0; i < R.rameauxCotes; i++) {
    const cote = i % 2 ? 1 : -1, x = -2.95 + 5.9 * ((i + alea()) / R.rameauxCotes), y = entre(0.6, BASE + hausseMax - 0.06);
    const z0 = entre(0.12, 0.26), z1 = entre(0.52, 0.66), dx = entre(-0.16, 0.16), monte = entre(0.02, 0.12);
    rameau('cote', [V(x, y, cote * z0), V(x + dx * 0.4, y + monte, cote * (z0 + (z1 - z0) * 0.4)), V(x + dx * 0.8, y + monte * 0.7, cote * (z0 + (z1 - z0) * 0.78)), V(x + dx, y - entre(0.02, 0.09), cote * z1)], 0.0036, 0.0015);
  }

  // tubes : un seul maillage par matière ; au-delà de la pousse, les anneaux se referment sur la pointe
  function tubes(liste, mat) {
    const n = liste.length * ANNEAUX * (COTES + 1), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
    liste.forEach((s, k) => {
      s.debut = k * ANNEAUX * (COTES + 1);
      for (let j = 0; j < ANNEAUX; j++) {
        const T = s.p[Math.min(j + 1, ANNEAUX - 1)].clone().sub(s.p[Math.max(j - 1, 0)]).normalize();
        const U = V(0, 0, 1).cross(T); if (U.lengthSq() < 1e-4) U.set(1, 0, 0); U.normalize();
        const W = T.clone().cross(U);
        for (let c = 0; c <= COTES; c++) {
          const a = (c / COTES) * Math.PI * 2, i = s.debut + j * (COTES + 1) + c;
          U.clone().multiplyScalar(Math.cos(a)).addScaledVector(W, Math.sin(a)).toArray(nor, i * 3);
          uv[i * 2] = c / COTES; uv[i * 2 + 1] = (j / (ANNEAUX - 1)) * s.L * 6;
          if (j < ANNEAUX - 1 && c < COTES) idx.push(i, i + 1, i + COTES + 1, i + 1, i + COTES + 2, i + COTES + 1);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(teinter(g, mat), mat); m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
    return { m, liste, pos, nor };
  }
  const groupe = new THREE.Group(); groupe.name = 'Vigne ajoutée';
  const lots = [tubes(rameaux.filter((s) => s.bois), mats.bois), tubes(rameaux.filter((s) => !s.bois), mats.rameau)];

  // ---- feuilles ---------------------------------------------------------------
  // Même construction que les feuilles d'origine : une plaque de 3 x 5 points, texture découpée.
  // Origine au point d'attache du pétiole (u = 0,5 ; v = 0,81), +Y vers la pointe, +Z vers le dessus.
  function plaque(creux, tombe) {
    const p = [], uv = [], idx = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) {
      const u = i / 2, v = j / 4, x = (u - 0.5) * 0.98, y = (0.81 - v) * 1.08;
      p.push(x, y, creux * x * x - tombe * y * y); uv.push(u, v);
      if (j < 4 && i < 2) { const a = j * 3 + i; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  const feuilles = [[], [], [], []];
  const haut = V(0, 1, 0), r = V(), n = V(), y = V(), xx = V(), hasard = () => V(entre(-1, 1), entre(-1, 1), entre(-1, 1));
  for (const s of rameaux) {
    if (s.bois) continue;
    const pas = Math.max(3, Math.round(s.L / R.ecartNoeuds));
    for (let k = 1; k <= pas; k++) for (let d = 0; d < 2; d++) {
      const t = (k - 0.5 * d) / pas, q = t * (ANNEAUX - 1), i = Math.min(ANNEAUX - 2, Math.floor(q));
      const noeud = s.p[i].clone().lerp(s.p[i + 1], q - i);
      if (s.type === 'haut' && noeud.y < BASE - 0.06) continue;       // déjà feuillu dans le modèle d'origine
      const T = s.p[i + 1].clone().sub(s.p[i]).normalize(), a = k * 2.4 + d * Math.PI + entre(-0.5, 0.5);
      const U = V(1, 0, 0).cross(T); if (U.lengthSq() < 1e-3) U.set(0, 0, 1); U.normalize();
      const W = T.clone().cross(U), dehors = Math.sign(noeud.z) || 1;
      r.copy(U).multiplyScalar(Math.cos(a)).addScaledVector(W, Math.sin(a)); r.z += dehors * 0.45; r.normalize();
      const attache = noeud.clone().addScaledVector(r, entre(0.03, 0.075)).addScaledVector(haut, entre(0, 0.02));
      if (Math.abs(attache.x) < 0.24 && Math.abs(attache.z) < 0.24) continue;
      n.copy(r).multiplyScalar(0.55).addScaledVector(haut, 0.6).addScaledVector(hasard(), 0.38); n.z += dehors * 0.3; n.normalize();
      y.copy(r).multiplyScalar(0.7).addScaledVector(haut, -0.7).addScaledVector(hasard(), 0.35); y.addScaledVector(n, -y.dot(n)).normalize();
      xx.copy(y).cross(n);
      const lot = Math.floor(alea() * 4);
      feuilles[lot].push({ s, t, noeud, attache, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xx, y, n)), taille: R.feuille * entre(0.72, 1.18), teinte: entre(0.86, 1.1) });
    }
  }
  const inst = feuilles.map((f, k) => {
    const m = new THREE.InstancedMesh(teinter(plaque(k % 2 ? 0.5 : -0.35, k < 2 ? 0.28 : 0.5), mats.feuilles[k % mats.feuilles.length]), mats.feuilles[k % mats.feuilles.length], f.length);
    m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    return m;
  });
  const total = feuilles.reduce((a, f) => a + f.length, 0);
  const petioles = new THREE.InstancedMesh(teinter(new THREE.CylinderGeometry(0.0011, 0.0014, 1, 3, 1, true).translate(0, 0.5, 0), mats.rameau), mats.rameau, total);
  petioles.frustumCulled = false; petioles.castShadow = false; petioles.receiveShadow = true;
  groupe.add(...lots.map((l) => l.m), ...inst, petioles);
  groupe.visible = false;       // rien à l'écran tant que pousser() n'a pas placé les feuilles
  scene.add(groupe);

  // ---- pousse -------------------------------------------------------------------
  let cle = '';
  const M = new THREE.Matrix4(), E = V(), Q = new THREE.Quaternion(), D = V(), P = V(), C = new THREE.Color();
  /** hausse : m au-dessus de la hauteur de base ; large : 0 (étroite) à 1 (large) ; demi : demi-longueur du rang, m. */
  function pousser(hausse, large, demi) {
    const k = `${hausse.toFixed(3)} ${large.toFixed(3)} ${demi.toFixed(2)}`;
    if (k === cle) return;
    cle = k;
    groupe.visible = hausse > 0.005 || large > 0.005;
    const limite = BASE + hausse, ouvre = doux(hausse / 0.07);
    for (const s of rameaux) {
      let t = 0;
      if (Math.abs(s.x) < demi - 0.13) {
        if (s.type === 'haut') t = ouvre * Math.min(1, Math.max(0, (BASE + hausse * s.f - s.y0) / (s.y1 - s.y0)));
        else t = large * doux((limite - s.y0 + 0.02) / 0.12);
      }
      s.t = t;
    }
    for (const { m, liste, pos, nor } of lots) {
      for (const s of liste) for (let j = 0; j < ANNEAUX; j++) {
        const tj = Math.min(j / (ANNEAUX - 1), s.t), q = tj * (ANNEAUX - 1), i = Math.min(ANNEAUX - 2, Math.floor(q));
        P.copy(s.p[i]).lerp(s.p[i + 1], q - i);
        const ray = s.t <= 0 || j / (ANNEAUX - 1) > s.t ? 0 : s.r0 + (s.r1 - s.r0) * (tj / s.t);
        for (let c = 0; c <= COTES; c++) { const o = (s.debut + j * (COTES + 1) + c) * 3; pos[o] = P.x + nor[o] * ray; pos[o + 1] = P.y + nor[o + 1] * ray; pos[o + 2] = P.z + nor[o + 2] * ray; }
      }
      m.geometry.attributes.position.needsUpdate = true;
    }
    let np = 0;
    feuilles.forEach((liste, f) => {
      let c = 0;
      for (const x of liste) {
        const g = doux((x.s.t - x.t) / 0.12 + 0.15);
        if (x.s.t <= 0.02 || g <= 0.02) continue;
        const e = x.taille * g * (1 - 0.35 * x.t / x.s.t);           // feuilles plus petites vers la pointe
        inst[f].setMatrixAt(c, M.compose(P.copy(x.noeud).lerp(x.attache, g), x.q, E.setScalar(e)));
        inst[f].setColorAt(c++, C.setScalar(x.teinte));
        D.copy(P).sub(x.noeud); const l = D.length();
        petioles.setMatrixAt(np++, M.compose(x.noeud, Q.setFromUnitVectors(haut, D.divideScalar(l || 1)), E.set(1, l, 1)));
      }
      inst[f].count = c; inst[f].instanceMatrix.needsUpdate = true; inst[f].instanceColor.needsUpdate = true;
    });
    petioles.count = np; petioles.instanceMatrix.needsUpdate = true;
  }
  return { groupe, pousser, compte: () => ({ feuilles: inst.reduce((a, m) => a + m.count, 0), rameaux: rameaux.filter((s) => s.t > 0.02).length }) };
}
