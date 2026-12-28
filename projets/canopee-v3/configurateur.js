// Canopée V3 — configurateur de gamme (module de projet pour le moteur visionneuse-3d, ANTEMIC).
// Version, largeur de vigne, longueur, hauteur : tout le catalogue est dans le JSON (config.gamme).
//
// Adresse : &version=telescopique|aerienne &largeur=95|140 &longueur=4|5|6 &hauteur=154..220
//           &miniature=1 (&boucle=1) : produit seul sur fond transparent, pour une application.
// postMessage reçu : { type:'configurer', version?, largeur?, longueur?, hauteur? }
//             émis : { source:'visionneuse', type:'configuration', configuration:{…} }
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { creerVigne } from './vigne.js';

const fr = (n, d = 2) => n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

export async function demarrer(api) {
  const { THREE, stage, config, parNom, pastilles, relatif, params, anim, canvas } = api;
  const G = config.gamme, H = G.hauteur;
  const version = (id) => G.versions.find((v) => v.id === id);
  const largeur = (id) => G.largeurs.find((v) => v.id === id);
  const miniature = params.get('miniature') === '1', boucle = params.get('boucle') === '1';

  // ---- état -----------------------------------------------------------------
  /** Ramène toute demande (adresse, iframe, clic) à une configuration du catalogue. */
  function valider(d, base) {
    const c = { ...base };
    if (version(d.version)) c.version = d.version;
    const v = version(c.version);
    if (largeur(+d.largeur)) c.largeur = +d.largeur;
    if (!v.largeurs.includes(c.largeur)) c.largeur = v.largeurs[0];
    if (G.longueurs.some((x) => x.id === +d.longueur)) c.longueur = +d.longueur;
    const h = parseFloat(d.hauteur);
    if (Number.isFinite(h)) c.hauteur = h;
    else if (d.version && d.version !== base.version) c.hauteur = v.hauteur;
    c.hauteur = Math.round(Math.min(H.max, Math.max(H.min, c.hauteur)) / H.pas) * H.pas;
    return c;
  }
  let conf = valider(Object.fromEntries(['version', 'largeur', 'longueur', 'hauteur'].map((k) => [k, params.get(k)])), G.defaut);
  let posee = null;            // configuration dont la toile est affichée
  let releve = (conf.hauteur - H.base) / 100;   // rehausse affichée, en m (animée)
  let demi = null;             // demi-longueur affichée du rang, en m (animée)

  // ---- pièces -----------------------------------------------------------------
  const etiquetees = [];
  stage.gltf.scene.traverse((o) => {
    const tag = o.userData?.v3;
    if (!tag || o === parNom.get('Cloths.001') || o === parNom.get('Cloths.002')) return;      // la toile est remplacée, jamais masquée
    const n = /n(\d+)/.exec(tag)?.[1], w = /w(\d+)/.exec(tag)?.[1];
    etiquetees.push({ o, n: n ? [...n].map(Number) : null, w: w ? +w : null });
  });
  const obj = (n) => parNom.get(n);
  const module3d = obj('Module'), toiles = [obj('Cloths.001'), obj('Cloths.002')];
  const meshDe = (o) => { let m = null; o.traverse((x) => { if (x.isMesh) m ??= x; }); return m; };
  const palissage = [['Cube', -1], ['Cube.001', 1], ['tt:COMPOUND822_001.004', -1], ['tt:COMPOUND822_001.005', -1], ['tt:COMPOUND822_001.006', 1], ['tt:COMPOUND822_001.007', 1]]
    .map(([n, s]) => ({ o: obj(n), s, x: obj(n)?.position.x, y: obj(n)?.position.y, sy: obj(n)?.scale.y, poteau: n.startsWith('Cube') })).filter((p) => p.o);
  const DEMI6 = 3.11;
  const demiPour = (L) => DEMI6 + (L - 6) * G.pasTravee;

  // boîtier : absent de la version Aérienne (seuls le mât, le capot et le mécanisme restent)
  const BOITIER = ['cote_boitier.002', 'Coque_metal.001', 'Coque_metal.001 140', 'Cadre.002', 'Cache capot', 'tt:COMPOUND019_001.001', 'tt:COMPOUND019_001.001 140',
    'tt:COMPOUND846_001.001', 'tt:COMPOUND846_001.001 140', 'tt:COMPOUND825_001.001', 'tt:COMPOUND825_001.001 140', 'tt:COMPOUND827_001.001', 'tt:COMPOUND832_001.001',
    'tt:COMPOUND817_001.001', 'tt:COMPOUND822_001.008', 'tt:COMPOUND822_001.009', 'tt:COMPOUND803_001.001', 'tt:COMPOUND816_001.001', 'tt:COMPOUND813_001.001',
    'tt:COMPOUND765_001.001', 'tt:COMPOUND771_001.001', 'tt:COMPOUND772_001.001', 'tt:COMPOUND774_001.001', 'tt:COMPOUND786_001.001', 'tt:COMPOUND787_001.001',
    'tt:COMPOUND790_001.001', 'tt:COMPOUND801_001.001', 'tt:COMPOUND804_001.001'].map(obj).filter(Boolean);

  // rehausse : tube entre l'ancrage (qui reste au sol) et le pied du module
  const metal = [...stage.materials].find(([n]) => n === 'Metal noir coque')?.[1];
  const matTube = (metal ? [...metal][0] : new THREE.MeshStandardMaterial({ color: '#0b0b0b', roughness: 0.5 }));
  const tube = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1).translate(0, 0.5, 0), matTube);
  tube.castShadow = tube.receiveShadow = true;
  tube.position.set(0.002, 0.03, 0.003);
  stage.scene.add(tube);

  // vigne : modèle d'origine inchangé, complété par des rameaux et des feuilles (vigne.js)
  const mat = (n) => [...(stage.materials instanceof Map ? stage.materials : new Map(stage.materials)).get(n) ?? []][0];
  const teintes = new Map();
  for (const n of [...config.roles.vigneFeuilles, ...config.roles.vigneBois]) obj(n)?.traverse((m) => {
    const c = m.isMesh && m.geometry.attributes.color;
    if (!c || teintes.has(m.material)) return;
    const t = [0, 0, 0];
    for (let i = 0; i < c.count; i++) { t[0] += c.getX(i); t[1] += c.getY(i); t[2] += c.getZ(i); }
    teintes.set(m.material, t.map((x) => x / c.count));
  });
  const vigne = miniature ? null : creerVigne({
    THREE, scene: stage.scene, teintes, hausseMax: (H.max - H.base) / 100, reglages: G.vigne,
    mats: { bois: mat('Vineyard_Bark.001'), rameau: mat('Vineyard_branch'), feuilles: [mat('Vineyard_leaf02'), mat('Vineyard_leaf03')] },
  });
  const largeVigne = () => (conf.largeur - G.largeurs[0].id) / (G.largeurs[G.largeurs.length - 1].id - G.largeurs[0].id);
  let large = largeVigne();     // 0 étroite, 1 large (animé)

  // fils de palissage : ramenés en coordonnées de la scène pour suivre la longueur du rang ;
  // en hauteur, un fil s'ajoute tous les PAS_FIL au-dessus du fil le plus haut
  const PAS_FIL = 0.3, fils = [];
  stage.scene.updateMatrixWorld(true);
  obj('cables')?.traverse((m) => {
    if (!m.isMesh || fils.length) return;
    const p = m.geometry.attributes.position, nr = m.geometry.attributes.normal, n = p.count, v = new THREE.Vector3();
    const a = new Float32Array(n * 3), b = new Float32Array(n * 3), N3 = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).toArray(a, i * 3); if (nr) v.fromBufferAttribute(nr, i).applyMatrix3(N3).normalize().toArray(b, i * 3); }
    m.geometry = m.geometry.clone();
    m.geometry.setAttribute('position', new THREE.BufferAttribute(a, 3));
    if (nr) m.geometry.setAttribute('normal', new THREE.BufferAttribute(b, 3));
    m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1); m.frustumCulled = false;
    fils.push({ m, y: 0 });
    const idx = m.geometry.index, hautes = [];
    for (let i = 0; i < idx.count; i += 3) { const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)]; if (t.every((k) => a[k * 3 + 1] > 0.7)) hautes.push(...t); }
    for (let y = PAS_FIL; y <= (H.max - H.base) / 100 + 1e-6; y += PAS_FIL) {
      const g = m.geometry.clone(); g.setIndex(hautes);
      const c = new THREE.Mesh(g, m.material); c.position.y = y; c.frustumCulled = false; c.castShadow = true;
      stage.scene.add(c); fils.push({ m: c, y });
    }
  });

  // ---- épaisseur : la toile livrée est une surface ; on lui ajoute une sous-face et un chant -------
  /** g : géométrie avec formes clés ; echelle : du repère du fichier vers les mètres ; cles : images des formes. */
  function epaissir(g, echelle, cles) {
    const ep = (G.epaisseurToile ?? 0) / echelle;
    if (!(ep > 0) || !g.index || !g.attributes.normal) return g;
    const n = g.attributes.position.count, idx = g.index.array, lire = (a) => {
      const f = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
      return f;
    };
    // contour : arêtes qui n'appartiennent qu'à un triangle, dans le sens des triangles
    const aretes = new Map();
    for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = idx[i + k], b = idx[i + (k + 1) % 3];
      if (!aretes.delete(b * n + a)) aretes.set(a * n + b, [a, b]);
    }
    const bord = [], rang = new Map(), avant = new Map(), apres = new Map();
    for (const [a, b] of aretes.values()) { apres.set(a, b); avant.set(b, a); for (const x of [a, b]) if (!rang.has(x)) { rang.set(x, bord.length); bord.push(x); } }
    const nb = bord.length, total = 2 * n + 2 * nb;
    // une pose = positions + normales des quatre nappes : dessus, dessous, chant haut, chant bas
    function pose(p, m, e) {
      const P = new Float32Array(total * 3), N = new Float32Array(total * 3);
      for (let i = 0; i < n; i++) {
        const o = i * 3, l = Math.hypot(m[o], m[o + 1], m[o + 2]) || 1;
        for (let c = 0; c < 3; c++) { const x = m[o + c] / l; P[o + c] = p[o + c]; N[o + c] = x; P[(n + i) * 3 + c] = p[o + c] - e * x; N[(n + i) * 3 + c] = -x; }
      }
      for (let k = 0; k < nb; k++) {
        const v = bord[k], a = (avant.get(v) ?? v) * 3, b = (apres.get(v) ?? v) * 3, o = v * 3;
        const tx = p[b] - p[a], ty = p[b + 1] - p[a + 1], tz = p[b + 2] - p[a + 2];
        let x = ty * N[o + 2] - tz * N[o + 1], y = tz * N[o] - tx * N[o + 2], z = tx * N[o + 1] - ty * N[o];
        const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
        for (const [q, s] of [[2 * n + k, v], [2 * n + nb + k, n + v]]) { for (let c = 0; c < 3; c++) P[q * 3 + c] = P[s * 3 + c]; N[q * 3] = x; N[q * 3 + 1] = y; N[q * 3 + 2] = z; }
      }
      return [P, N];
    }
    // repliée et tassée dans le boîtier, la toile est comprimée : l'épaisseur est réduite de moitié
    const finesse = (f) => { const t = Math.min(1, Math.max(0, (f - 110) / 60)); return ep * (1 - 0.5 * t * t * (3 - 2 * t)); };
    const p0 = lire(g.attributes.position), m0 = lire(g.attributes.normal), base = pose(p0, m0, finesse(cles[0]));
    const r = new THREE.BufferGeometry(), at = (a) => new THREE.BufferAttribute(a, 3);
    r.setAttribute('position', at(base[0])); r.setAttribute('normal', at(base[1]));
    const u0 = g.attributes.uv, uv = new Float32Array(total * 2), du = (G.epaisseurToile ?? 0) * 0.33;
    const poserUv = (q, v, d) => { uv[q * 2] = u0.getX(v) + d; uv[q * 2 + 1] = u0.getY(v) + d; };
    if (u0) { for (let i = 0; i < n; i++) { poserUv(i, i, 0); poserUv(n + i, i, 0); } bord.forEach((v, k) => { poserUv(2 * n + k, v, 0); poserUv(2 * n + nb + k, v, du); }); }
    r.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const tri = [...idx];
    for (let i = 0; i < idx.length; i += 3) tri.push(n + idx[i], n + idx[i + 2], n + idx[i + 1]);
    for (const [a, b] of aretes.values()) { const i = 2 * n + rang.get(a), j = 2 * n + rang.get(b); tri.push(i, i + nb, j, j, i + nb, j + nb); }
    r.setIndex(tri);
    r.morphTargetsRelative = true;
    r.morphAttributes.position = []; r.morphAttributes.normal = [];
    (g.morphAttributes.position ?? []).forEach((dp, k) => {
      const p = lire(dp), m = g.morphAttributes.normal ? lire(g.morphAttributes.normal[k]) : new Float32Array(n * 3);
      for (let i = 0; i < p.length; i++) { p[i] += p0[i]; m[i] += m0[i]; }
      const [P, N] = pose(p, m, finesse(cles[k + 1]));
      for (let i = 0; i < P.length; i++) { P[i] -= base[0][i]; N[i] -= base[1][i]; }
      r.morphAttributes.position.push(at(P)); r.morphAttributes.normal.push(at(N));
    });
    return r;
  }
  const preparer = (m, cles) => ({ geometrie: epaissir(m.geometry, m.scale.x, cles), position: m.position.clone(), rotation: m.quaternion.clone(), echelle: m.scale.clone(), cles });

  // ---- toile : un fichier par dimension, chargé à la demande -------------------
  const chargeur = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const cache = new Map();
  const lireCles = (o) => { let c = null; o.traverse((x) => { if (x.userData?.cles) c ??= String(x.userData.cles).split(' ').map(Number); }); return c; };
  {
    const m = meshDe(toiles[0]);
    cache.set(G.toileIncluse, Promise.resolve(preparer(m, lireCles(toiles[0]))));
  }
  function chargerToile(cle) {
    if (!cache.has(cle)) {
      const [l, L] = cle.split('_');
      const url = relatif(G.toiles.replace('{largeur}', l).replace('{longueur}', L)) + (config.version ? `?v=${config.version}` : '');
      const p = fetch(url).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.arrayBuffer(); })
        .then((b) => chargeur.parseAsync(b, ''))
        .then((g) => { const m = meshDe(g.scene); return preparer(m, lireCles(g.scene)); });
      p.catch(() => cache.delete(cle));   // réseau coupé : on pourra réessayer
      cache.set(cle, p);
    }
    return cache.get(cle);
  }
  let clesToile = null, imageToile = -1;
  function poserToile(t) {
    clesToile = t.cles; imageToile = -1;
    for (const o of toiles) {
      const m = meshDe(o);
      m.geometry = t.geometrie;
      m.position.copy(t.position); m.quaternion.copy(t.rotation); m.scale.copy(t.echelle);
      m.updateMorphTargets();
      m.frustumCulled = false;
    }
  }
  /** Forme de la toile à l'instant courant : mélange des deux formes clés qui l'encadrent. */
  function animerToile() {
    const f = Math.min(anim.t * G.ips, clesToile[clesToile.length - 1]);
    if (f === imageToile) return;
    imageToile = f;
    let i = 0;
    while (i < clesToile.length - 2 && clesToile[i + 1] < f) i++;
    const u = (f - clesToile[i]) / (clesToile[i + 1] - clesToile[i]);
    for (const o of toiles) {
      const w = meshDe(o).morphTargetInfluences;
      w.fill(0);
      if (i > 0) w[i - 1] = 1 - u;      // la forme 0 est la géométrie de base
      w[i] = u;
    }
  }

  // ---- application d'une configuration -----------------------------------------
  function cotesPour(c) {
    const L = c.longueur * G.pasTravee * 2 / 2, d = (c.hauteur - H.base) / 100, l = largeur(c.largeur);
    const demiL = L + 0.02, demiW = l.m / 2;
    const ouvert = [
      { texte: `${c.longueur} m`, de: [-demiL, 1.66 + d, 0.08 + demiW], a: [demiL, 1.66 + d, 0.08 + demiW] },
      { texte: l.texte, de: [demiL + 0.14, 1.6 + d, -demiW], a: [demiL + 0.14, 1.6 + d, demiW] },
      { texte: `${Math.round(c.hauteur)} cm`, de: [-demiL - 0.12, 0, 0.12], a: [-demiL - 0.12, c.hauteur / 100, 0.12] },
    ];
    const ferme = c.version === 'telescopique' ? [
      { texte: '32 cm', de: [-0.159, 1.18 + d, 0.12], a: [0.162, 1.18 + d, 0.12] },
      { texte: '20 cm', de: [0.21, 1.18 + d, -0.108], a: [0.21, 1.18 + d, 0.118] },
      { texte: `${Math.round(H.cote + d * 100)} cm ou plus`, de: [0.26, 0, 0.12], a: [0.26, 1.134 + d, 0.12] },
    ] : [];
    return { ferme, ouvert };
  }
  const ancres = new Map();     // positions d'origine des points d'intérêt
  function majPoints() {
    const d = (conf.hauteur - H.base) / 100, k = conf.longueur / 6;
    let numero = 0;
    for (const [id, x] of pastilles) {
      if (!api.crochets.pointMasque(x.p)) {     // numérotation continue, même si des points sont masqués
        x.el.firstChild.nodeValue = ++numero; x.btn.children[0].textContent = numero;
      }
      const o = x.p.ancre?.point;
      if (!o) continue;
      ancres.set(id, o);
      x.point.set(Math.abs(o[0]) > 0.5 ? o[0] * k : o[0], o[1] > 0.3 ? o[1] + d : o[1], o[2]);
    }
  }
  api.crochets.texte = (t) => t.replaceAll('{boitier}', Math.round(H.boitier + conf.hauteur - H.base)).replaceAll('{palissage}', Math.round(H.palissage + conf.hauteur - H.base));
  api.crochets.pointMasque = (p) => !!p.versions && !p.versions.includes(conf.version);

  // les vues enregistrées valent pour 6 m et 154 cm : elles suivent la hauteur du module
  const HAUTES = new Set(['generale', 'face', 'boitier', 'dessous']);
  api.transformerVue((r, id) => {
    const d = (conf.hauteur - H.base) / 100;
    if (typeof id === 'string' && !HAUTES.has(id)) return r;
    const f = id === 'dessous' || id === 'boitier' ? 1 : 0.6;
    r.cible.y += d * f; r.position.y += d * f;
    if (id === 'generale' || id === 'face') {
      const recul = (panneau && innerWidth > 900 ? 1.17 : 1) + d * 0.22 - (6 - conf.longueur) * 0.05;
      r.position.sub(r.cible).multiplyScalar(recul).add(r.cible);
    }
    const vm = config.vueMesures;
    if (vm && (id === vm.vue || id === vm.deploye?.vue)) r.position.sub(r.cible).multiplyScalar((innerWidth > 900 ? 1.12 : 1) + d * 0.25).add(r.cible);
    if (id === 'miniature') r.position.sub(r.cible).multiplyScalar(0.86 + (conf.longueur - 4) * 0.15).add(r.cible);
    if (id === 'dessous') r.position.x *= conf.longueur / 6;
    return r;
  }, (v) => v);

  function pieces() {
    const aerienne = conf.version === 'aerienne';
    for (const { o, n, w } of etiquetees) o.visible = (!n || n.includes(conf.longueur)) && (!w || w === conf.largeur);
    if (miniature) for (const n of [...config.roles.vigneFeuilles, ...config.roles.vigneBois]) { const o = obj(n); if (o) o.visible = false; }
    for (const o of BOITIER) if (aerienne) o.visible = false; else if (!o.userData.v3) o.visible = true;
  }
  function geste() {            // rehausse et longueur du rang : valeurs animées
    module3d.position.y = releve;
    const aerienne = conf.version === 'aerienne';
    tube.visible = aerienne || releve > 0.004;
    tube.scale.y = (aerienne ? 0.95 : 0.09) + releve;
    tube.scale.x = tube.scale.z = aerienne ? 0.7 : 1;
    if (!miniature) {
      vigne.pousser(Math.max(0, releve), large, demi);
      for (const p of palissage) {
        p.o.position.x = p.x + p.s * (demi - DEMI6);
        // les accroches du poteau étaient masquées dans la scène d'origine : elles le restent
        if (p.poteau) { const k = (1.15 + releve) / 1.15; p.o.scale.y = p.sy * k; p.o.position.y = p.y * k; } else p.o.visible = false;
      }
      for (const f of fils) { f.m.scale.x = demi / DEMI6; f.m.visible = f.y <= releve + 0.005; }
    }
  }

  let jeton = 0;
  async function configurer(demande, { immediat = false } = {}) {
    const avant = conf;
    conf = valider(demande, conf);
    const cle = `${conf.largeur}_${conf.longueur}`, moi = ++jeton;
    majPanneau();
    if (cle !== posee) {
      panneau?.classList.add('charge');
      let t;
      try { t = await chargerToile(cle); } catch (e) {
        if (moi !== jeton) return;
        conf = avant; panneau?.classList.remove('charge'); majPanneau();
        message('Cette dimension n’a pas pu être chargée. Vérifiez la connexion, puis réessayez.');
        return;
      }
      if (moi !== jeton) return;       // un autre choix a été fait entre-temps
      poserToile(t); posee = cle;
      panneau?.classList.remove('charge');
    }
    pieces();
    const v = version(conf.version);
    api.bornerFerme(v.replieImage ? v.replieImage / G.ips : stage.clips[0].duration);
    imageToile = -1;
    if (immediat) { releve = (conf.hauteur - H.base) / 100; demi = demiPour(conf.longueur); large = largeVigne(); }
    geste();
    api.construireCotes(cotesPour(conf));
    const d = conf.hauteur - H.base, m = demiPour(conf.longueur) + 0.14;
    api.deplacerNiveaux({ hauteurs: { rognage: (H.rognage + d) / 100, palissage: (H.palissage + d) / 100 }, xMin: -m, xMax: m });
    majPoints();
    for (const b of document.querySelectorAll('.niveau')) b.hidden = conf.version === 'aerienne';
    const p = config.points.find((x) => x.id === api.etat.point);
    if (p && api.crochets.pointMasque(p)) api.activerPoint(null); else api.appliquerEtat();
    if (miniature && !immediat) api.allerVue('miniature');
    majPanneau(); majAdresse(); emettre();
  }

  // ---- panneau -------------------------------------------------------------------
  let panneau = null, bulle = null;
  const reference = () => `${conf.version === 'aerienne' ? 'AER' : 'TEL'}-${conf.largeur}-${conf.longueur}00-${conf.hauteur}`;
  function lien() {
    const u = new URL(location.href);
    for (const k of ['version', 'largeur', 'longueur', 'hauteur']) u.searchParams.set(k, conf[k]);
    u.hash = '';
    return u;
  }
  function majAdresse() { if (!miniature) try { const u = lien(); u.hash = location.hash; history.replaceState(null, '', u); } catch { /* fichier local */ } }
  function message(t) {
    if (!bulle) return;
    bulle.textContent = t; bulle.hidden = false;
    clearTimeout(message.t); message.t = setTimeout(() => { bulle.hidden = true; }, 3500);
  }
  function choix(cle, titre, options) {
    return `<fieldset class="cfg-champ" data-cle="${cle}"><legend>${titre}</legend><div class="cfg-choix">${options.map((o) =>
      `<button type="button" data-valeur="${o.id}" aria-pressed="false"><b>${o.nom ?? o.texte}</b>${o.nom && o.texte ? `<small>${o.texte}</small>` : ''}</button>`).join('')}</div></fieldset>`;
  }
  function construirePanneau() {
    const style = document.createElement('link');
    style.rel = 'stylesheet'; style.href = relatif('configurateur.css') + (config.version ? `?v=${config.version}` : '');
    if (!document.documentElement.dataset.horsConnexion) document.head.append(style);     // fichier unique : styles déjà dans la page
    if (miniature) { document.body.classList.add('miniature'); return; }
    document.body.classList.add('configurateur');
    panneau = document.createElement('section');
    panneau.className = 'cfg verre';
    panneau.setAttribute('aria-label', 'Configuration de la Canopée');
    panneau.innerHTML = `
      <button type="button" class="cfg-tete" aria-expanded="true"><span class="cfg-titre">Votre Canopée</span><span class="cfg-court"></span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      <div class="cfg-corps">
        ${G.versions.length > 1 ? choix('version', 'Version', G.versions.map((v) => ({ id: v.id, texte: v.nom }))) : ''}
        <p class="cfg-provisoire" hidden></p>
        ${choix('largeur', 'Vigne', G.largeurs)}
        ${choix('longueur', 'Longueur', G.longueurs)}
        <div class="cfg-champ"><label for="cfg-hauteur">Hauteur de la toile <output></output></label>
          <input id="cfg-hauteur" type="range" min="${H.min}" max="${H.max}" step="${H.pas}">
          <div class="cfg-bornes"><span>${fr(H.min / 100)} m</span><span>${fr(H.max / 100)} m</span></div></div>
        <dl class="cfg-resume"><div><dt>Surface de toile</dt><dd data-r="surface"></dd></div><div data-ligne="boitier"><dt>Boîtier fermé</dt><dd data-r="boitier"></dd></div><div><dt>Référence</dt><dd data-r="ref"></dd></div></dl>
        <button type="button" class="cfg-lien">Copier le lien</button>
      </div>
      <p class="cfg-bulle" role="status" hidden></p>`;
    document.querySelector('.scene').append(panneau);
    bulle = panneau.querySelector('.cfg-bulle');
    panneau.querySelectorAll('fieldset button').forEach((b) => b.addEventListener('click', () => configurer({ [b.closest('fieldset').dataset.cle]: b.dataset.valeur })));
    const r = panneau.querySelector('input');
    r.addEventListener('input', () => configurer({ hauteur: r.value }));
    const tete = panneau.querySelector('.cfg-tete');
    const plier = (oui) => { panneau.classList.toggle('plie', oui); tete.setAttribute('aria-expanded', String(!oui)); };
    tete.addEventListener('click', () => plier(!panneau.classList.contains('plie')));
    const editeur = () => config.reglagesAutorises !== false && location.hash.includes('reglages');
    if (editeur()) document.body.classList.add('avec-editeur');      // l'éditeur occupe le bord gauche
    if (!location.protocol.startsWith('http') || window.claude) panneau.querySelector('.cfg-lien').textContent = 'Copier la référence';
    if (innerWidth <= 760 || editeur()) plier(true);
    // la fiche d'un point et le panneau partagent le bord gauche : sur écran bas, le panneau se replie
    window.addEventListener('visionneuse:point', (e) => { if (e.detail && (innerWidth <= 760 || innerHeight < 960)) plier(true); });
    panneau.querySelector('.cfg-lien').addEventListener('click', async () => {
      // page de démonstration claude.ai ou fichier local : l'adresse ne porte pas la configuration
      const heberge = location.protocol.startsWith('http') && !window.claude;
      try { await navigator.clipboard.writeText(heberge ? lien().href : reference()); message(heberge ? 'Lien copié' : `Référence copiée : ${reference()}`); }
      catch { message(`Copie impossible ici. Référence : ${reference()}`); }
    });
  }
  function majPanneau() {
    if (!panneau) return;
    const v = version(conf.version), l = largeur(conf.largeur);
    for (const b of panneau.querySelectorAll('fieldset button')) {
      const cle = b.closest('fieldset').dataset.cle;
      b.setAttribute('aria-pressed', String(String(conf[cle]) === b.dataset.valeur));
      if (cle === 'largeur') { b.disabled = !v.largeurs.includes(+b.dataset.valeur); b.title = b.disabled ? `Non proposée en version ${v.nom}` : ''; }
    }
    const pr = panneau.querySelector('.cfg-provisoire');
    pr.hidden = !v.provisoire; pr.textContent = v.provisoire ?? '';
    panneau.querySelector('input').value = conf.hauteur;
    panneau.querySelector('input').style.setProperty('--part', `${((conf.hauteur - H.min) / (H.max - H.min)) * 100}%`);
    panneau.querySelector('output').textContent = `${fr(conf.hauteur / 100)} m`;
    const r = (k, t) => { panneau.querySelector(`[data-r="${k}"]`).textContent = t; };
    r('surface', `${fr(l.m * conf.longueur, 1)} m²`);
    r('boitier', `${Math.round(H.boitier + conf.hauteur - H.base)} cm`);
    panneau.querySelector('[data-ligne="boitier"]').hidden = conf.version === 'aerienne';
    r('ref', reference());
    panneau.querySelector('.cfg-court').textContent = `${v.nom} ${l.texte.replace(' m', '')} × ${conf.longueur}\u00a0m · h ${fr(conf.hauteur / 100)}\u00a0m`;
  }

  // ---- iframe --------------------------------------------------------------------
  function emettre() {
    if (window.parent === window) return;
    window.parent.postMessage({ source: 'visionneuse', type: 'configuration', configuration: { ...conf, reference: reference(), surface: +(largeur(conf.largeur).m * conf.longueur).toFixed(2), boitier: conf.version === 'aerienne' ? null : H.boitier + conf.hauteur - H.base } }, '*');
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || window.parent === window || e.data?.type !== 'configurer') return;
    configurer(e.data);
  });

  // ---- miniature --------------------------------------------------------------------
  if (miniature) {
    for (const n of ['sol', 'cables', ...palissage.map((p) => p.o.name)]) { const o = obj(n); if (o) o.visible = false; }
    for (const p of palissage) p.o.visible = false;
    config.points = []; for (const x of pastilles.values()) x.el.remove(); pastilles.clear();
    for (const n of ['tt:COMPOUND835_001.001', 'tt:COMPOUND820_001.001']) { const o = obj(n); if (o) o.visible = false; }
    const v = { position: [3.9, 2.5, 5.2], cible: [0, 1.02, 0], libelle: '' };
    config.vues.miniature = v; config.vueInitiale = 'miniature'; HAUTES.add('miniature');
    canvas.addEventListener('click', () => api.deployer(!api.ouvert()));
    let attente = 0;
    if (boucle) api.surImage((dt) => { if (anim.t !== anim.cible) { attente = 0; return; } attente += dt; if (attente > 1.4) { attente = 0; api.deployer(!api.ouvert()); } });
  }

  // ---- cadrage : le produit est centré dans la zone laissée libre par le panneau ------------
  let decal = 0;
  function cadrer(dt = 1) {
    const l = canvas.clientWidth, h = canvas.clientHeight;
    const vise = panneau && innerWidth > 900 && !panneau.classList.contains('plie') ? 118 : 0;
    const d = Math.abs(vise - decal) < 0.5 ? vise : decal + (vise - decal) * (1 - Math.exp(-dt * 7));
    const v = api.camera.view;
    if (d === decal && v && v.fullWidth === l && v.fullHeight === h) return;
    decal = d;
    api.camera.setViewOffset(l, h, -d, 0, l, h);
  }

  // ---- boucle ------------------------------------------------------------------------
  construirePanneau();
  await configurer({}, { immediat: true });
  if (posee === null) { conf = { ...G.defaut }; await configurer({}, { immediat: true }); }
  api.surImage((dt) => {
    const hr = (conf.hauteur - H.base) / 100, hd = demiPour(posee ? +posee.split('_')[1] : conf.longueur), hl = posee ? largeVigne() : large, k = 1 - Math.exp(-dt * 9);
    if (Math.abs(hr - releve) > 1e-4 || Math.abs(hd - demi) > 1e-4 || Math.abs(hl - large) > 1e-4) {
      large = Math.abs(hl - large) < 2e-3 ? hl : large + (hl - large) * k * 0.6;
      releve = Math.abs(hr - releve) < 1e-3 ? hr : releve + (hr - releve) * k;
      demi = Math.abs(hd - demi) < 1e-3 ? hd : demi + (hd - demi) * k;
      geste();
    }
    if (clesToile) animerToile();
    if (!miniature) cadrer(dt);
  });
  window.canopee = { vigne, configurer, animerToile, configuration: () => ({ ...conf }), reference, pret: () => posee === `${conf.largeur}_${conf.longueur}` };
}
