// Icônes au trait (24 × 24), celles des maquettes.
import { creerSvg } from './dom.js';

const TRACES = {
  recherche: 'M11 4.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 0 0 0-13M16 16l4.5 4.5',
  donnees: 'M20 11a8 8 0 0 0-14.3-4L3 9.500M3 4v5.500h5.500M4 13a8 8 0 0 0 14.300 4l2.700-2.500M21 20v-5.500h-5.500',
  accueil: 'M4 11l8-7 8 7v9h-5.500v-6h-5v6H4z',
  fiche: 'M6 3.500h9l4 4v13H6zM9 11h7M9 14.500h7M9 18h4',
  fermer: 'M6 6l12 12M18 6L6 18',
  poubelle: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  bornes: 'M4 6v12M20 6v12M7.500 12h9M10 9l-3 3 3 3M14 9l3 3-3 3',
  plus: 'M12 5v14M5 12h14',
  moins: 'M5 12h14',
  recadrer: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  reglages: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  retour: 'M20 12H5M11 6l-6 6 6 6',
  personnes: 'M9 11a3.500 3.500 0 1 0 0-7a3.500 3.500 0 0 0 0 7M2.500 20c0-4 2.500-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.300.700 3.500 2.600 3.500 5.500',
  alerte: 'M12 4L2.500 20h19zM12 10v4.500M12 17.200v.300',
  temps: 'M7.500 7.500l3.500 7M13.500 15l3-8M8 6h6M6 4a2 2 0 1 0 0 4a2 2 0 0 0 0-4M17 3a2 2 0 1 0 0 4a2 2 0 0 0 0-4M12 14.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 0 0 0-5',
  lien: 'M10 14a4.500 4.500 0 0 0 6.400 0l3.200-3.200a4.500 4.500 0 0 0-6.400-6.400l-1.200 1.200M14 10a4.500 4.500 0 0 0-6.400 0l-3.200 3.200a4.500 4.500 0 0 0 6.400 6.400l1.200-1.200',
  arbre: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  filtre: 'M4 5h16l-6 7.500V19l-4-2v-4.500z',
  carte: 'M12 21c-4-4.500-6.500-8-6.500-11.500a6.500 6.500 0 0 1 13 0C18.500 13 16 16.500 12 21M12 7.500a2 2 0 1 0 0 4a2 2 0 0 0 0-4',
  prenom: 'M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8M5 20.500c0-4 3-6 7-6s7 2 7 6',
  nom: 'M12 3a5.500 5.500 0 1 0 0 11a5.500 5.500 0 0 0 0-11M12 8.500V21',
  metier: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  deces: 'M6 21V4h12l-3 4 3 4H6',
  duree: 'M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9',
  mariage: 'M9 9a5.500 5.500 0 1 0 0 11a5.500 5.500 0 0 0 0-11M15 9a5.500 5.500 0 1 1 0 11a5.500 5.500 0 0 1 0-11M10 5l2-2 2 2-2 2.500z',
  calendrier: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500V8M15.500 3.500V8',
  comparer: 'M5 20V9M10 20V4M15 20v-7M20 20V7',
  rapport: 'M5 4h14v16H5zM9 9h6M9 12.500h6M9 16h3',
};

export function picto(nom, taille = 20) {
  return creerSvg('svg', { width: taille, height: taille, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, creerSvg('path', { d: TRACES[nom] }));
}

// Remplace les <i data-picto="…"> d'une page par leur icône.
export function poserPictos(racine = document) {
  for (const e of racine.querySelectorAll('i[data-picto]')) e.replaceWith(picto(e.dataset.picto));
}
