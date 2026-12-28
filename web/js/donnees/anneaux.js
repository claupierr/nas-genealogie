// Cercles des naissances et des décès : surface proportionnelle au total d'un lieu, partagée entre les deux. Sans dessin.
import { taille } from '../noyau/calcul.js';

export const FAITS = ['naissance', 'deces'];

// Faits montrés, d'après l'adresse : un seul, ou les deux.
export const faitsMontres = (texte) => (FAITS.includes(texte) ? [texte] : FAITS);

// Toucher un fait dans la légende le masque ou le remet ; toucher le dernier montré remet les deux. Rend ce qu'il faut écrire dans l'adresse.
export function basculerFait(montres, fait) {
  const suite = FAITS.filter((f) => montres.includes(f) !== (f === fait));
  return suite.length === 1 ? suite[0] : null;
}

// effectifs : [{ naissance, deces }, …] (donnees/migrations.js). Pour chacun : { n, r, parts: [[fait, début, fin], …] }, angles depuis le haut dans le sens
// des aiguilles d'une montre ; r est nul si n l'est. Le plus grand total prend le plus grand rayon.
export function partager(effectifs, montres, rayons) {
  const totaux = effectifs.map((e) => montres.reduce((s, f) => s + e[f], 0)), plus = Math.max(1, ...totaux);
  return effectifs.map((e, k) => {
    const n = totaux[k], parts = [];
    let angle = -Math.PI / 2;
    for (const f of montres) if (e[f]) parts.push([f, angle, angle += 2 * Math.PI * e[f] / n]);
    return { n, parts, r: n && taille(rayons, n, plus) };
  });
}
