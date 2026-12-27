// Écran Statistiques : les ascendants ou les descendants d'une personne, une carte par thème. Tout nombre ouvre la liste de ce qu'il compte, puis la fiche d'une personne.
import { $, $$ } from '../noyau/dom.js';
import { lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { activerOndulations } from '../noyau/mouvement.js';
import { poserPictos } from '../noyau/pictos.js';
import { changerAdresse, lireAdresse, reprendreSession, suivreRetour } from '../noyau/adresse.js';
import { nomComplet, pluriel, prenom } from '../noyau/format.js';
import { SENS, lireSens } from '../donnees/filtres.js';
import { CARTES, ecrireListe, lireListe } from '../donnees/statistiques.js';
import { activerBalayage } from '../gestes/balayage.js';
import { activerReplis, refermer } from '../rendu/animation.js';
import { definirBranches } from '../rendu/branches.js';
import { Carte } from '../rendu/cartes.js';
import { montrerPersonnes, montrerValeurs } from '../rendu/decompte.js';
import { montrerEtat, preparerFiltres, preparerRecherche } from '../rendu/entete.js';
import { Panneau } from '../rendu/panneau.js';

const FILTRES = ['de', 'a', 'sexe'];
let etat, cartes, panneau, centre = null, filtresLus = null, demande, listeLue = null, numero = 0;

// Personne dont on compte la lignée : ouvrir une fiche depuis une liste ne la change pas.
const autour = () => { const adresse = lireAdresse(); return adresse.get('autour') ?? adresse.get('personne') ?? etat.centrale; };
function filtres() {
  const adresse = lireAdresse();
  return { focus: autour(), sens: lireSens(adresse), ...Object.fromEntries(FILTRES.filter((c) => adresse.has(c) && adresse.get(c) !== 'tout').map((c) => [c, adresse.get(c)])) };
}
const tousPrenoms = () => lireAdresse().get('prenoms') === 'tous';

// --- Cartes ---

function reglages() {
  const adresse = lireAdresse(), sens = lireSens(adresse), ref = autour();  // la carte n'a pas le filtre du sexe
  const carte = new URLSearchParams({ personne: ref, autour: ref, parcours: 'non', de: adresse.get('de') ?? 'tout', a: adresse.get('a') ?? 'tout', mode: 'points', perimetre: sens });
  return { sens, tousPrenoms: tousPrenoms(), adresseCarte: `carte.html?${carte}` };
}

// Une carte après l'autre, de haut en bas : les premières n'attendent pas les dernières.
async function remplir() {
  const cle = JSON.stringify([filtres(), tousPrenoms()]);
  if (cle === filtresLus) { for (const c of cartes) if (c.reponse) c.montrer(c.reponse, reglages()); return; }
  filtresLus = cle;
  demande?.abort();
  demande = new AbortController();
  const { signal } = demande;
  for (const c of cartes) c.attendre();
  delete $('#cartes').dataset.pret;
  try {
    for (const c of cartes) {
      const mesures = c.mesures(tousPrenoms()).map((m) => ['mesure', m]);
      const reponse = await lire(`/api/statistiques?${new URLSearchParams([...Object.entries(filtres()), ...mesures])}`, signal);
      centre = reponse.focus;
      montrerCentre(reponse.personnes);
      c.montrer(reponse, reglages());
    }
    $('#cartes').dataset.pret = cle;
  } catch (erreur) {
    if (erreur.name === 'AbortError') return;  // un filtre plus récent a remplacé cette demande
    filtresLus = null;
    signaler(erreur.message, true);
  }
}

function montrerCentre(personnes) {
  const sens = lireSens(lireAdresse());
  $('#qui').textContent = nomComplet(centre);
  $('#resume').textContent = `${pluriel(personnes, sens.slice(0, -1))}. Choisir une ligne, un point ou un nombre pour voir la liste.`;
  document.title = `${nomComplet(centre)}, ${sens} — Statistiques`;
}

function montrerCommandes() {
  const sens = lireSens(lireAdresse());
  for (const b of $$('[data-sens]')) b.setAttribute('aria-pressed', b.dataset.sens === sens);
}

// --- Liste et fiche ---

function ouvrir(criteres) {
  changerAdresse({ liste: ecrireListe(criteres), fiche: null });
  suivreListe();
}

function surPersonne(ref) {
  changerAdresse({ personne: ref, autour: ref === autour() ? null : autour(), fiche: 1 });
  suivreFiche();
}

function centrer(ref) {
  changerAdresse({ personne: ref, autour: null, fiche: null, liste: null });
  suivreFiche();
  suivreAdresse();
}

async function suivreListe() {
  const criteres = lireListe(lireAdresse().get('liste')), cle = JSON.stringify([criteres, filtres()]), n = ++numero;
  if (!criteres) { $('#liste').hidden = true; listeLue = null; return; }
  if (cle === listeLue) return;
  try {
    const peindre = criteres.valeurs ? await montrerValeurs(criteres, filtres(), { ouvrir })
      : await montrerPersonnes(criteres, filtres(), { changer: (plus) => ouvrir({ ...criteres, ...plus }), surPersonne });
    if (n !== numero) return;  // une autre liste a été demandée entre-temps
    listeLue = cle;
    peindre();
  } catch (erreur) { signaler(erreur.message, true); }
}

async function suivreFiche() {
  const adresse = lireAdresse(), ref = adresse.get('personne');
  if (!adresse.has('fiche') || !ref) { $('#panneau').classList.remove('ouvert'); return; }
  try {
    const fiche = await lire(`/api/personnes/${encodeURIComponent(ref)}`);
    if (lireAdresse().get('personne') !== ref) return;
    panneau.montrer(fiche);
    $('#centrer').hidden = ref === autour();
    $('#centrer').textContent = `Statistiques de ${prenom(fiche)}`;
    $('#centrer').onclick = () => centrer(ref);
  } catch (erreur) { signaler(erreur.message, true); }
}

async function suivreAdresse() {
  montrerCommandes();
  await remplir();
  await suivreListe();
}

$('#fermer-liste').onclick = () => refermer($('#liste'), () => { changerAdresse({ liste: null }); return suivreListe(); });
for (const b of $$('[data-sens]')) b.onclick = () => { changerAdresse({ sens: b.dataset.sens === SENS[0] ? null : b.dataset.sens, liste: null }); suivreAdresse(); };

// --- Démarrage ---

poserPictos();
activerOndulations();
activerReplis();
activerBalayage();
preparerRecherche(centrer);
try {
  etat = await lire('/api/etat');
  reprendreSession(etat.session, signaler);
  montrerEtat(etat);
  if (etat.base) {
    definirBranches(etat.branches);
    cartes = CARTES.map((c) => new Carte(c, { ouvrir, surOption: (e) => { changerAdresse({ prenoms: e.target.checked ? 'tous' : null }); suivreAdresse(); } }));
    $('#cartes').replaceChildren(...cartes.map((c) => c.element));
    $('#ecran').hidden = false;
    panneau = new Panneau(etat, { surChoix: surPersonne, surCentrale: () => { filtresLus = listeLue = null; suivreAdresse(); } });
    const montrerFiltres = preparerFiltres(etat, suivreAdresse);  // pas d'aperçu : chaque période demande ses nombres au serveur
    suivreRetour(() => { montrerFiltres(); suivreFiche(); suivreAdresse(); });
    suivreFiche();
    await suivreAdresse();
  } else $('#sans-donnees').hidden = false;
} catch (erreur) { signaler(erreur.message, true); }
