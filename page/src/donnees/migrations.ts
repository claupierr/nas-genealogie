// Carte des migrations, sans dessin : réponse du serveur, regroupement des lieux et des trajets, courbes.
import { limiter } from '../noyau/calcul.ts';
import type { Personne } from '../noyau/modeles.ts';
import type { Filtres } from './filtres.ts';
import { faitRetenu } from './filtres.ts';
import type { Ligne } from './listes.ts';
import { objet } from './listes.ts';

interface PersonnesRecues { champs_personne: string[]; personnes: Ligne[] }
export interface MigrationsRecues extends PersonnesRecues {
  champs_site: string[]; sites: Ligne[]; champs_compte: string[]; comptes: Ligne[]; champs_trajet: string[]; trajets: Ligne[];
  absents: { sans_lieu: number; a_verifier: number; sans_date: number };
}
export interface Position { latitude: number; longitude: number }
export interface Site extends Position { cle: string; commune: string; departement: string; pays: string; x: number; y: number; k: number; total: number }
export interface Compte { site: number; annee: number; branche: number; type: string | null; n: number }
export interface Trajet { personne: Personne; de: number; a: number; annee: number; signe: string }
export interface Migrations { sites: Site[]; comptes: Compte[]; trajets: Trajet[]; absents: MigrationsRecues['absents'] }
export interface Groupe { x: number; y: number; nom: string; sites: Site[]; n: number }
export interface Groupes { groupes: Groupe[]; groupeDe: Groupe[] }
export type EffectifLieu = Record<'total' | 'naissance' | 'deces' | 'trajets', number>;
export interface Reuni { de: Groupe; a: Groupe; n: number; annee: number }
export interface Etape extends Position { cle: string; commune: string; faits: { type: string; annee: number | null; signe: string }[] }

export const lirePersonnes = ({ champs_personne: champs, personnes }: PersonnesRecues) => personnes.map((v) => objet<Personne>(champs, v));

// Position sur la carte du monde (Mercator), de 0 à 1 dans chaque sens.
export function mercator(latitude: number, longitude: number) {
  const phi = limiter(latitude, -85, 85) * Math.PI / 180;
  return { x: (longitude + 180) / 360, y: (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2 };
}

export function lireMigrations(recu: MigrationsRecues): Migrations {
  const personnes = lirePersonnes(recu);
  const sites = recu.sites.map((v, k) => { const s = objet<Site>(recu.champs_site, v); return { ...s, ...mercator(s.latitude, s.longitude), k, total: 0 }; });
  const comptes = recu.comptes.map((v) => objet<Compte>(recu.champs_compte, v));
  for (const c of comptes) sites[c.site].total += c.n;
  const trajets = recu.trajets.map((v) => { const t = objet<Trajet & { personne: number }>(recu.champs_trajet, v); return { ...t, personne: personnes[t.personne] }; });
  return { sites, comptes, trajets, absents: recu.absents };
}

// Lieux à moins de `ecart` pixels d'un plus important : réunis avec lui. `monde` : largeur du monde en pixels à ce zoom.
// Ne dépend que du zoom : les groupes ne bougent pas avec les filtres.
export function grouper(sites: Site[], monde: number, ecart: number): Groupes {
  const cases = new Map<string, Groupe[]>(), groupes: Groupe[] = [], groupeDe = new Array<Groupe>(sites.length);
  for (const s of [...sites].sort((a, b) => b.total - a.total || a.k - b.k)) {
    const i = Math.floor(s.x * monde / ecart), j = Math.floor(s.y * monde / ecart);
    let choisi: Groupe | null = null, mieux = ecart;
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
      (cases.get(cle) ?? cases.set(cle, []).get(cle)!).push(choisi);
    }
    groupeDe[s.k] = choisi;
  }
  return { groupes, groupeDe };
}

// Ce que retiennent les filtres : effectifs de chaque groupe et trajets identiques réunis (même départ, même arrivée).
export function rassembler({ comptes, trajets }: Pick<Migrations, 'comptes' | 'trajets'>, { groupes, groupeDe }: Groupes, filtres: Filtres) {
  const effectifs = groupes.map((): EffectifLieu => ({ total: 0, naissance: 0, deces: 0, trajets: 0 }));
  for (const c of comptes) {
    if (!faitRetenu(c.branche, c.annee, filtres)) continue;
    const e = effectifs[groupeDe[c.site].n];
    e.total += c.n;
    if (c.type) e[c.type as 'naissance' | 'deces'] += c.n;
  }
  const reunis = new Map<string, Reuni>(), passes: Trajet[] = [];
  for (const t of trajets) {
    if (!faitRetenu(t.personne.branche, t.annee, filtres)) continue;
    passes.push(t);
    const de = groupeDe[t.de], a = groupeDe[t.a];
    if (de === a) continue;
    effectifs[de.n].trajets++;
    effectifs[a.n].trajets++;
    const cle = `${de.n},${a.n}`, connu = reunis.get(cle);
    if (connu) { connu.n++; connu.annee = t.annee; /* rangés par année */ } else reunis.set(cle, { de, a, n: 1, annee: t.annee });
  }
  return { effectifs, reunis: [...reunis.values()].sort((a, b) => a.annee - b.annee), passes };
}

// Événements de chaque lieu que retiennent les filtres : rang du lieu → nombre. montres : faits à compter, ou null pour tous.
export function parLieu({ comptes }: Pick<Migrations, 'comptes'>, filtres: Filtres, montres: string[] | null = null) {
  const totaux = new Map<number, number>();
  for (const c of comptes) if (faitRetenu(c.branche, c.annee, filtres) && (!montres || montres.includes(c.type!))) totaux.set(c.site, (totaux.get(c.site) ?? 0) + c.n);
  return totaux;
}

// Courbe d'un trajet entre deux points de l'écran, arrêtée au bord des cercles ; l'aller et le retour ne se confondent pas.
export function courbe(a: { x: number; y: number }, b: { x: number; y: number }, rayonB: number) {
  const dx = b.x - a.x, dy = b.y - a.y, cx = (a.x + b.x) / 2 - dy * 0.16, cy = (a.y + b.y) / 2 + dx * 0.16;
  const fx = b.x - cx, fy = b.y - cy, longueur = Math.hypot(fx, fy) || 1, retrait = Math.min(rayonB + 2, longueur * 0.8);
  return { cx, cy, x: b.x - fx / longueur * retrait, y: b.y - fy / longueur * retrait, angle: Math.atan2(fy, fx) };
}

// Cadre [[ouest, sud], [est, nord]] où se trouve l'essentiel : quelques lieux lointains ne réduisent pas la carte à un point.
export function essentiel(points: Position[], part = 0.02): [[number, number], [number, number]] {
  const borne = (cle: keyof Position, q: number) => { const v = points.map((p) => p[cle]).sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(q * v.length))]; };
  return [[borne('longitude', part), borne('latitude', part)], [borne('longitude', 1 - part), borne('latitude', 1 - part)]];
}
