// Recherche pendant la frappe : l'action part quand on s'arrête d'écrire, une seule fois.
const DELAI = 150;  // ms

export function suivreFrappe(champ, action) {
  let attente;
  champ.oninput = () => { clearTimeout(attente); attente = setTimeout(action, DELAI); };
}
