// Écran Statistiques : les ascendants ou les descendants d'une personne, une carte par thème. Tout nombre ouvre la liste de ce qu'il compte, puis la fiche d'une personne.
import { $, enfoncer, surAppui } from '../noyau/dom.js';
import { lire } from '../noyau/api.js';
import { signaler, tenter } from '../noyau/message.js';
import { changerAdresse, lireAdresse, suivreRetour } from '../noyau/adresse.js';
import { nomComplet, pluriel, prenom } from '../noyau/format.js';
import { chargerFiche } from '../donnees/fiche.js';
import { ecrireSens, lireFocus, lireSens } from '../donnees/filtres.js';
import { CARTES, ecrireListe, lireListe } from '../donnees/statistiques.js';
import { refermer } from '../rendu/animation.js';
import { Carte } from '../rendu/cartes.js';
import { montrerPersonnes, montrerValeurs } from '../rendu/decompte.js';
import { preparerFiltres } from '../rendu/entete.js';
import { Panneau } from '../rendu/panneau.js';
import { demarrer } from './demarrage.js';

const FILTRES = ['de', 'a', 'sexe'];
let etat, cartes, panneau, centre = null, filtresLus = null, demande, listeLue = null, numero = 0;

const autour = () => lireFocus(lireAdresse(), etat.centrale);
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
  const choisi = lireSens(lireAdresse());
  enfoncer('sens', (sens) => sens === choisi);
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
  await tenter(async () => {
    const peindre = criteres.valeurs ? await montrerValeurs(criteres, filtres(), { ouvrir })
      : await montrerPersonnes(criteres, filtres(), { changer: (plus) => ouvrir({ ...criteres, ...plus }), surPersonne });
    if (n !== numero) return;  // une autre liste a été demandée entre-temps
    listeLue = cle;
    peindre();
  });
}

async function suivreFiche() {
  const adresse = lireAdresse(), ref = adresse.get('personne');
  if (!adresse.has('fiche') || !ref) { $('#panneau').classList.remove('ouvert'); return; }
  await tenter(async () => {
    const fiche = await chargerFiche(ref);
    if (lireAdresse().get('personne') !== ref) return;
    panneau.montrer(fiche);
    $('#centrer').hidden = ref === autour();
    $('#centrer').textContent = `Statistiques de ${prenom(fiche)}`;
    $('#centrer').onclick = () => centrer(ref);
  });
}

async function suivreAdresse() {
  montrerCommandes();
  await remplir();
  await suivreListe();
}

$('#fermer-liste').onclick = () => refermer($('#liste'), () => { changerAdresse({ liste: null }); return suivreListe(); });
surAppui('sens', (sens) => { changerAdresse({ sens: ecrireSens(sens), liste: null }); suivreAdresse(); });

// --- Démarrage ---

async function preparerCartes(recu) {
  etat = recu;
  cartes = CARTES.map((c) => new Carte(c, { ouvrir, surOption: (e) => { changerAdresse({ prenoms: e.target.checked ? 'tous' : null }); suivreAdresse(); } }));
  $('#cartes').replaceChildren(...cartes.map((c) => c.element));
  panneau = new Panneau(etat, { surChoix: surPersonne, surCentrale: () => { filtresLus = listeLue = null; suivreAdresse(); } });
  const montrerFiltres = preparerFiltres(etat, suivreAdresse);  // pas d'aperçu : chaque période demande ses nombres au serveur
  suivreRetour(() => { montrerFiltres(); suivreFiche(); suivreAdresse(); });
  suivreFiche();
  await suivreAdresse();
}

demarrer({ surPersonne: centrer, ouvrir: preparerCartes });
