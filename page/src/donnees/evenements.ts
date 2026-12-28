// Événements d'une fiche : libellés français, réunion des doublons entre fichiers, désaccords à trancher.
import type { Evenement, Fiche, Lieu } from '../noyau/modeles.ts';

export type EvenementReuni = Evenement & { fichiers: number[] };
export interface Desaccord { champ: string; libelle: string; valeurs: { fichier: number; texte: string; affichee: boolean }[] }

const TYPES: Record<string, string> = {
  BIRT: 'Naissance', BAPM: 'Baptême', DEAT: 'Décès', BURI: 'Inhumation', CREM: 'Crémation', ADOP: 'Adoption', CONF: 'Confirmation',
  FCOM: 'Première communion', ORDN: 'Ordination', NATU: 'Naturalisation', EMIG: 'Émigration', IMMI: 'Immigration', CENS: 'Recensement',
  PROB: 'Homologation du testament', WILL: 'Testament', GRAD: 'Diplôme', RETI: 'Retraite', OCCU: 'Profession', RESI: 'Résidence', TITL: 'Titre',
  EDUC: 'Études', RELI: 'Religion', NATI: 'Nationalité', DSCR: 'Description', PROP: 'Biens', CAST: 'Condition',
  MARR: 'Mariage', DIV: 'Divorce', DIVF: 'Demande de divorce', ENGA: 'Fiançailles', MARB: 'Publication des bans', MARC: 'Contrat de mariage',
  MARL: 'Autorisation de mariage', MARS: 'Convention de mariage', ANUL: 'Annulation du mariage',
};
export const libelle = (e: Pick<Evenement, 'type' | 'nature'>) => (['EVEN', 'FACT'].includes(e.type) ? e.nature || 'Événement' : TYPES[e.type] ?? e.type);

const ROLES: Record<string, string> = { witness: 'Témoin', godfather: 'Parrain', godmother: 'Marraine', godparent: 'Parrain ou marraine', friend: 'Ami', informant: 'Déclarant',
  declarant: 'Déclarant', officiator: 'Officiant', clergy: 'Prêtre', other: 'Autre' };
export const role = (brut: string) => ROLES[brut.toLowerCase()] ?? (brut || 'Présent');

export const lieuDit = (lieu: Lieu | null) => (lieu ? [[lieu.commune, lieu.subdivision].filter(Boolean).join(', '),
  lieu.departement || (lieu.pays && lieu.pays.toLowerCase() !== 'france' ? lieu.pays : '')].filter(Boolean).join(' · ') : '');

const sansCasse = (texte: string) => texte.toLowerCase();
const commune = (e: Evenement) => sansCasse(e.lieu?.commune ?? '');
const quartier = (e: Evenement) => sansCasse(e.lieu?.subdivision ?? '');
// Un fichier plus précis que l'autre (quartier, date ou lieu seul renseigné) ne le contredit pas.
const compatibles = (a: string, b: string) => !a || !b || a === b;

// Un même événement donné par deux fichiers n'apparaît qu'une fois, avec ses deux origines, toutes ses notes, sources et témoins.
export function reunir(evenements: Evenement[]) {
  const uniques: EvenementReuni[] = [];
  for (const e of evenements) {
    const connu = uniques.find((u) => u.type === e.type && u.couple === e.couple && u.date_origine === e.date_origine && !u.fichiers.includes(e.fichier)
      && sansCasse(u.valeur) === sansCasse(e.valeur) && commune(u) === commune(e) && compatibles(quartier(u), quartier(e)));
    if (!connu) { uniques.push({ ...e, fichiers: [e.fichier] }); continue; }
    connu.fichiers.push(e.fichier);
    if (!quartier(connu) && quartier(e)) connu.lieu = e.lieu;
    for (const champ of ['notes', 'sources'] as const) connu[champ] = [...new Set([...connu[champ], ...e[champ]])];
    if (!connu.temoins.length) connu.temoins = e.temoins;
  }
  return uniques;
}

export function metiers(evenements: Evenement[]) {
  const uniques = new Map(evenements.filter((e) => e.type === 'OCCU' && e.valeur).map((e) => [sansCasse(e.valeur), e.valeur]));
  return [...uniques.values()];
}

const RANG: Record<string, number> = { BIRT: 0, BAPM: 1, DEAT: 8, BURI: 9, CREM: 9 };
// Ordre de la vie ; un événement sans date suit la place habituelle de son type.
export const ordonner = <E extends Evenement>(evenements: E[]) => [...evenements].sort((a, b) =>
  (a.ordre && b.ordre ? a.ordre.localeCompare(b.ordre) : 0) || (RANG[a.type] ?? 5) - (RANG[b.type] ?? 5));

const CHAMPS = { nom: 'Nom', prenoms: 'Prénoms', sexe: 'Sexe' };
const SEXES: Record<string, string> = { M: 'Homme', F: 'Femme' };

// Champs sur lesquels les fichiers se contredisent : [{ champ, libelle, valeurs: [{ fichier, texte, affichee }] }].
export function desaccords(fiche: Fiche): Desaccord[] {
  if (fiche.fiches.length < 2) return [];
  const trouves: Desaccord[] = [];
  const proposer = (champ: string, intitule: string, valeurs: { fichier: number; texte: string; retenue: boolean }[]) => {
    const retenue = Math.max(0, valeurs.findIndex((v) => v.retenue));
    trouves.push({ champ, libelle: intitule, valeurs: valeurs.map(({ fichier, texte }, k) => ({ fichier, texte, affichee: k === retenue })) });
  };
  for (const [champ, intitule] of Object.entries(CHAMPS)) {
    const valeurs = fiche.fiches.map((f) => ({ fichier: f.fichier, texte: champ === 'sexe' ? SEXES[f.sexe] ?? '' : f[champ as 'nom' | 'prenoms'], retenue: f.retenus.includes(champ) }))
      .filter((v) => v.texte);
    if (new Set(valeurs.map((v) => sansCasse(v.texte))).size > 1) proposer(champ, intitule, valeurs);
  }
  for (const type of ['BIRT', 'BAPM', 'DEAT', 'BURI']) {
    const valeurs = fiche.fiches.map((f) => ({ f, e: fiche.evenements.find((x) => x.type === type && x.fichier === f.fichier)! }))
      .filter(({ e }) => e && (e.date_origine || e.lieu));
    const contredit = valeurs.some(({ e: a }) => valeurs.some(({ e: b }) => !compatibles(a.date_origine, b.date_origine)
      || !compatibles(commune(a), commune(b)) || !compatibles(quartier(a), quartier(b))));
    if (contredit) {
      proposer(type, TYPES[type], valeurs.map(({ f, e }) => ({
        fichier: f.fichier, texte: [e.date, lieuDit(e.lieu)].filter(Boolean).join(', '), retenue: f.retenus.includes(type) })));
    }
  }
  return trouves;
}
