// Formes des réponses du serveur (src/api) que plusieurs modules lisent.
import type { ValeursSession } from './session.ts';

export interface Personne {
  ref: string; nom: string; prenoms: string; sexe: string; branche: number;
  naissance: number | null; signe_naissance: string; lieu_naissance: string;
  deces: number | null; signe_deces: string; deces_connu: boolean; vivant: boolean;
}

export interface Couple { conjoint: PersonneLiee | null; enfants: PersonneLiee[]; nombre: number }  // combien ils en ont eu, montrés ou non

// Personne d'une lignée, reliée aux siens. `duree` : son âge, ou celui de son décès à partir de cinq ans ; `enfants` : combien elle en a eu, présents ou non dans la lignée ;
// `freres` : combien ils sont dans sa fratrie, demis et elle compris, null si ses parents sont inconnus ou si elle est morte avant cinq ans ; `survivants` : ceux qui ont dépassé cinq ans.
export interface PersonneLiee extends Personne {
  fin: number; metier: string; domaine: string | null; duree: number | null; mariage: number | null; enfants: number | null; freres: number | null; survivants: number | null;
  consanguinite: number | null; transmise: number | null;
  parents?: (PersonneLiee | null | undefined)[]; couples?: Couple[]; fratrie?: PersonneLiee[]; relais?: boolean;
  portee?: number;  // combien d'enfants ses parents ont eus ensemble
  cousins?: { nombres: number[]; fratries: Fratrie[] };  // de la personne centrale seulement ; nombres : par degré, demandés ou non
}

// Oncle ou tante qui mène à un cousin, puis leurs enfants, jusqu'à ce cousin.
export interface Noeud { personne: PersonneLiee; enfants: Noeud[] }
// Frères et sœurs d'un ascendant ; communs : les parents partagés avec lui (0 : les deux, 1 : le père, 2 : la mère).
export interface Fratrie { ascendant: PersonneLiee; generation: number; communs: number; membres: Noeud[] }

export interface Lieu { commune: string; code: string; departement: string; pays: string; subdivision: string }

interface Temoin { role: string; personne: Personne | null; note: string }

export interface Evenement {
  type: string; valeur: string; fichier: number; couple: number | null; date: string; date_origine: string; ordre: string; lieu: Lieu | null;
  heure: string; nature: string; cause: string; ages: Record<string, string>; temoins: Temoin[]; notes: string[]; sources: string[];
}

interface FicheFichier {
  fichier: number; xref: string; individu: number; nom: string; prenoms: string; sexe: string; filiation: string; surnom: string; autres_noms: string[];
  retenus: string[]; notes: string[]; sources: string[]; divers: { etiquette: string; valeur: string }[];
}

export type Enfant = Personne & { filiation?: string };
export type Frere = Personne & { communs: number };  // comme ceux d'une Fratrie

export interface Fiche extends Personne {
  fiches: FicheFichier[]; evenements: Evenement[]; parents: { pere: Personne | null; mere: Personne | null; filiation: string }[];
  unions: { id: number; conjoint: Personne | null; enfants: Enfant[] }[]; fratrie: Frere[]; survivants: number;
}

// Lien de sang entre deux personnes : ce que la première est pour la seconde, générations de chacune à l'ancêtre ou au couple commun, références du chemin.
export interface Branche { lien: string; montees: number; descentes: number; ancetres: Personne[]; chemin: string[] }

export interface Parente { etapes: { lien: string; personne: Personne }[]; chemin: Personne[]; sang: string | null; branches: Branche[]; total: number }

// branches : du père à la mère ; ancetres : les siens dont les parents sont apparentés, avec leur coefficient.
export interface Consanguinite { coefficient: number | null; transmise: number | null; pere: Personne | null; mere: Personne | null; branches: Branche[]; total: number; ancetres: [Personne, number][] }

export interface Reglages { seuil_vivant: number; fratries: boolean; conjoints: boolean; distance_min: number }

export interface Bilan { nom: string; ajoutees: number; modifiees: number; disparues: number; avant: number; apres: number }

interface Tache {
  phase: 'repos' | 'construction' | 'confirmation' | 'echec'; etape?: string; part?: number | null; erreur?: string; bilan?: Bilan[];
  termine?: { action: string; bilan: Bilan[] | null; orphelins: number };
}



export interface Etat {
  base: boolean; tache: Tache; reglages: Reglages; session: ValeursSession; a_appliquer: boolean; branches: { id: number; nom: string }[];
  source_modifiee: boolean; source_erreur?: string; centrale: string; annees: { premiere: number; debut: number } | null; jonction: boolean;
}
