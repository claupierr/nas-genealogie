// Bannière commune : pastille d'état, recherche d'une personne, filtres.
import { $, $$, creer } from '../noyau/dom.js';
import { lire } from '../noyau/api.js';
import { nomComplet, vie } from '../noyau/format.js';
import { apercevoir, changerAdresse, lireAdresse } from '../noyau/adresse.js';
import { retenir, session } from '../noyau/session.js';
import { ecrireAnnee, lireAnnee, lireFiltres } from '../donnees/filtres.js';
import { nomBranche, teinte } from './branches.js';
import { Frise } from './frise.js';

export function montrerEtat(etat) {
  const pastille = $('#etat');
  const [classe, texte] = etat.tache.phase === 'construction' ? ['occupe', 'Lecture…']
    : etat.tache.phase === 'confirmation' ? ['avis', 'À confirmer']
      : etat.source_erreur ? ['erreur', 'Dossier illisible']
        : !etat.base ? ['avis', 'Aucune donnée']
          : etat.source_modifiee ? ['avis', 'Fichiers modifiés']
            : etat.a_appliquer ? ['avis', 'Choix à appliquer'] : ['pret', 'À jour'];
  pastille.className = classe;
  pastille.textContent = texte;
}

let choixAttendu = null;  // prochaine personne trouvée : pour un autre usage que la navigation

export function chercherPersonne(surChoix) {
  if ($('#recherche').hidden) $('#chercher').click();
  choixAttendu = surChoix;
}

const ecrire = ({ de, a }) => ({ de: ecrireAnnee(de), a: ecrireAnnee(a) });

// Boîte « Filtres », dont chaque champ est gardé dans l'adresse sous son nom, et frise de la période. `surFiltre()` : le filtre vient de
// changer ; `surApercu()` : la période change sous le doigt, lireAdresse la donne déjà. Rend de quoi relire l'adresse, à appeler avant de l'appliquer.
export function preparerFiltres(etat, surFiltre, { surApercu = null } = {}) {
  const champs = $$('#filtres [name]'), ids = [...etat.branches.map((b) => b.id), ...(etat.jonction ? [0] : [])];
  $('#filtres [name="branche"]')?.append(...ids.map((id) => creer('option', { value: id, textContent: nomBranche(id) })));
  const montrer = () => {
    const adresse = lireAdresse();
    for (const c of champs) c.value = adresse.get(c.name) ?? '';
    changerAdresse(ecrire(frise.montrer(lireFiltres(adresse))), true);  // une période hors de la barre y est ramenée
    $('#filtrer').classList.toggle('actif', champs.some((c) => c.value !== ''));
  };
  const changer = (valeurs) => { changerAdresse(valeurs); montrer(); surFiltre(); };
  const frise = new Frise($('#frise'), { annees: etat.annees, barre: { de: lireAnnee(session.barre_de), a: lireAnnee(session.barre_a) },
    surBarre: ({ de, a }) => retenir({ barre_de: ecrireAnnee(de), barre_a: ecrireAnnee(a) }), surPeriode: (periode) => changer(ecrire(periode)),
    surApercu: (periode) => { apercevoir(periode && ecrire(periode)); if (periode) surApercu?.(); else surFiltre(); } });
  for (const c of champs) c.onchange = () => changer({ [c.name]: c.value });
  $('#sans-filtre').onclick = () => changer({ ...ecrire({ de: null, a: null }), ...Object.fromEntries(champs.map((c) => [c.name, null])) });
  montrer();
  return montrer;
}

// Panneau de recherche : `surChoix(ref)` reçoit la personne choisie ; `pourQui()` : début de l'intitulé, à chaque ouverture.
export function preparerRecherche(surChoix, pourQui = () => '') {
  const bouton = $('#chercher'), panneau = $('#recherche'), champ = $('input', panneau), liste = $('ul', panneau), vide = $('p', panneau);
  const intitule = $('label > span', panneau), consigne = intitule.textContent;
  let demande, attente;

  const montrer = (ouvrir) => {
    panneau.hidden = !ouvrir;
    choixAttendu = null;
    bouton.setAttribute('aria-expanded', ouvrir);
    if (ouvrir) { intitule.textContent = pourQui() + consigne; champ.value = ''; liste.replaceChildren(); vide.hidden = true; champ.focus(); }
  };
  const chercher = async () => {
    demande?.abort();
    demande = new AbortController();
    const texte = champ.value.trim();
    try {
      const trouvees = texte ? await lire(`/api/recherche?q=${encodeURIComponent(texte)}`, demande.signal) : [];
      vide.textContent = 'Personne ne correspond.';
      vide.hidden = !texte || trouvees.length > 0;
      liste.replaceChildren(...trouvees.map((p) => creer('li', {}, creer('button', {
        type: 'button', dataset: { teinte: teinte(p.branche) }, onclick: () => { const suite = choixAttendu ?? surChoix; montrer(false); suite(p.ref); } },
      creer('span', { className: 'puce' }), creer('span', {}, creer('b', { textContent: nomComplet(p) }), creer('small', { textContent: vie(p) }))))));
    } catch (erreur) {
      if (erreur.name === 'AbortError') return;  // une frappe plus récente a remplacé cette demande
      vide.textContent = erreur.message;
      vide.hidden = false;
    }
  };
  bouton.onclick = () => montrer(panneau.hidden);
  champ.oninput = () => { clearTimeout(attente); attente = setTimeout(chercher, 150); };
  champ.onkeydown = (e) => { if (e.key === 'Enter') $('button', liste)?.click(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panneau.hidden) { montrer(false); bouton.focus(); } });
  document.addEventListener('pointerdown', (e) => { if (!panneau.hidden && !panneau.contains(e.target) && !bouton.contains(e.target)) montrer(false); });
}
