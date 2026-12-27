// Carte des migrations, sans dessin : réponse du serveur, regroupement des lieux et des trajets, courbes, lieu sous le doigt.
import { faitRetenu } from './filtres.js';

const objet = (champs, valeurs) => Object.fromEntries(champs.map((c, k) => [c, valeurs[k]]));
export const lirePersonnes = ({ champs_personne: champs, personnes }) => personnes.map((v) => objet(champs, v));

// Position sur la carte du monde (Mercator), de 0 à 1 dans chaque sens.
export function mercator(latitude, longitude) {
  const phi = Math.max(-85, Math.min(85, latitude)) * Math.PI / 180;
  return { x: (longitude + 180) / 360, y: (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2 };
}

export function lireMigrations(recu) {
  const personnes = lirePersonnes(recu);
  const sites = recu.sites.map((v, k) => { const s = objet(recu.champs_site, v); return { ...s, ...mercator(s.latitude, s.longitude), k, total: 0 }; });
  const comptes = recu.comptes.map((v) => objet(recu.champs_compte, v));
  for (const c of comptes) sites[c.site].total += c.n;
  const trajets = recu.trajets.map((v) => { const t = objet(recu.champs_trajet, v); return { ...t, personne: personnes[t.personne] }; });
  return { sites, comptes, trajets, absents: recu.absents };
}

// Lieux à moins de `ecart` pixels d'un plus important : réunis avec lui. `monde` : largeur du monde en pixels à ce zoom.
// Ne dépend que du zoom : les groupes ne bougent pas avec les filtres.
export function grouper(sites, monde, ecart) {
  const cases = new Map(), groupes = [], groupeDe = new Array(sites.length);
  for (const s of [...sites].sort((a, b) => b.total - a.total || a.k - b.k)) {
    const i = Math.floor(s.x * monde / ecart), j = Math.floor(s.y * monde / ecart);
    let choisi = null, mieux = ecart;
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
      for (const g of cases.get(`${a},${b}`) ?? []) {
        const d = Math.hypot(g.x - s.x, g.y - s.y) * monde;
        if (d < mieux) { mieux = d; choisi = g; }
      }
    }
    if (choisi) choisi.sites.push(s);
    else {
      choisi = { x: s.x, y: s.y, nom: s.commune, sites: [s], n: groupes.length };
      groupes.push(choisi);
      const cle = `${i},${j}`;
      (cases.get(cle) ?? cases.set(cle, []).get(cle)).push(choisi);
    }
    groupeDe[s.k] = choisi;
  }
  return { groupes, groupeDe };
}

// Ce que retiennent les filtres : effectifs de chaque groupe et trajets identiques réunis (même départ, même arrivée, même branche).
export function rassembler({ comptes, trajets }, { groupes, groupeDe }, filtres) {
  const effectifs = groupes.map(() => ({ total: 0, naissance: 0, deces: 0, trajets: 0 }));
  for (const c of comptes) {
    if (!faitRetenu(c.branche, c.annee, filtres)) continue;
    const e = effectifs[groupeDe[c.site].n];
    e.total += c.n;
    if (c.type) e[c.type] += c.n;
  }
  const reunis = new Map(), passes = [];
  for (const t of trajets) {
    if (!faitRetenu(t.personne.branche, t.annee, filtres)) continue;
    passes.push(t);
    const de = groupeDe[t.de], a = groupeDe[t.a];
    if (de === a) continue;
    effectifs[de.n].trajets++;
    effectifs[a.n].trajets++;
    const cle = `${de.n},${a.n},${t.personne.branche}`, connu = reunis.get(cle);
    if (connu) { connu.n++; connu.annee = t.annee; /* rangés par année */ } else reunis.set(cle, { de, a, branche: t.personne.branche, n: 1, annee: t.annee });
  }
  return { effectifs, reunis: [...reunis.values()].sort((a, b) => a.annee - b.annee), passes };
}

// Événements de chaque lieu que retiennent les filtres : rang du lieu → nombre. montres : faits à compter, ou null pour tous.
export function parLieu({ comptes }, filtres, montres = null) {
  const totaux = new Map();
  for (const c of comptes) if (faitRetenu(c.branche, c.annee, filtres) && (!montres || montres.includes(c.type))) totaux.set(c.site, (totaux.get(c.site) ?? 0) + c.n);
  return totaux;
}

// Courbe d'un trajet entre deux points de l'écran, arrêtée au bord des cercles ; l'aller et le retour ne se confondent pas.
export function courbe(a, b, rayonB) {
  const dx = b.x - a.x, dy = b.y - a.y, cx = (a.x + b.x) / 2 - dy * 0.16, cy = (a.y + b.y) / 2 + dx * 0.16;
  const fx = b.x - cx, fy = b.y - cy, longueur = Math.hypot(fx, fy) || 1, retrait = Math.min(rayonB + 2, longueur * 0.8);
  return { cx, cy, x: b.x - fx / longueur * retrait, y: b.y - fy / longueur * retrait, angle: Math.atan2(fy, fx) };
}

// Cercle { x, y, r } le plus proche du point, à `tolerance` pixels près autour de lui, ou null.
export function cercleSous(cercles, x, y, tolerance) {
  let choisi = null, mieux = tolerance;
  for (const c of cercles) {
    const ecart = Math.hypot(c.x - x, c.y - y) - c.r;
    if (ecart < mieux) { mieux = ecart; choisi = c; }
  }
  return choisi;
}

// Cadre [[ouest, sud], [est, nord]] où se trouve l'essentiel : quelques lieux lointains ne réduisent pas la carte à un point.
export function essentiel(points, part = 0.02) {
  const borne = (cle, q) => { const v = points.map((p) => p[cle]).sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(q * v.length))]; };
  return [[borne('longitude', part), borne('latitude', part)], [borne('longitude', 1 - part), borne('latitude', 1 - part)]];
}
