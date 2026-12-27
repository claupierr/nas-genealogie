// Écran Statistiques : une carte par thème. Tout nombre ouvre la liste de ce qu'il compte, puis la fiche d'une personne.
import { $, $$, creer } from '../noyau/dom.js';
import { lire } from '../noyau/api.js';
import { signaler } from '../noyau/message.js';
import { activerOndulations } from '../noyau/mouvement.js';
import { poserPictos } from '../noyau/pictos.js';
import { changerAdresse, lireAdresse, reprendreSession, suivreRetour } from '../noyau/adresse.js';
import { pluriel } from '../noyau/format.js';
import { CARTES, ecrireListe, lireListe } from '../donnees/statistiques.js';
import { activerBalayage } from '../gestes/balayage.js';
import { activerReplis, refermer } from '../rendu/animation.js';
import { definirBranches, legende, nomBranche } from '../rendu/branches.js';
import { Carte } from '../rendu/cartes.js';
import { montrerPersonnes, montrerValeurs } from '../rendu/decompte.js';
import { montrerEtat, preparerFiltres, preparerRecherche } from '../rendu/entete.js';
import { Panneau } from '../rendu/panneau.js';

const FILTRES = ['branche', 'de', 'a', 'sexe', 'perimetre'];
let cartes, panneau, branches = [], filtresLus = null, demande, listeLue = null, numero = 0;

const filtres = () => { const adresse = lireAdresse(); return Object.fromEntries(FILTRES.filter((c) => adresse.has(c) && adresse.get(c) !== 'tout').map((c) => [c, adresse.get(c)])); };
const tousPrenoms = () => lireAdresse().get('prenoms') === 'tous';
const comparer = () => lireAdresse().get('comparer') === '1';

// --- Cartes ---

function reglages() {
  const communs = filtres(), { de, a } = Object.fromEntries(lireAdresse()), carte = new URLSearchParams({ ...communs, de, a, mode: 'points', perimetre: communs.perimetre ?? 'tous' });
  carte.delete('sexe');  // la carte n'a pas ce filtre
  return { comparer: comparer(), tousPrenoms: tousPrenoms(), adresseCarte: `carte.html?${carte}` };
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
      branches = reponse.branches;
      $('#resume').textContent = `${pluriel(reponse.personnes, 'personne')}. Choisir une ligne ou un nombre pour voir la liste.`;
      c.montrer(reponse, reglages());
    }
    $('#cartes').dataset.pret = cle;
  } catch (erreur) {
    if (erreur.name === 'AbortError') return;  // un filtre plus récent a remplacé cette demande
    filtresLus = null;
    signaler(erreur.message, true);
  }
}

function montrerCommandes() {
  const { branche = '' } = filtres();
  for (const b of $$('#branches [data-branche]')) b.setAttribute('aria-pressed', b.dataset.branche === branche);
  $('#comparer').setAttribute('aria-pressed', comparer());
}

// --- Liste et fiche ---

function ouvrir(criteres) {
  changerAdresse({ liste: ecrireListe(criteres), fiche: null });
  suivreListe();
}

function surPersonne(ref) {
  changerAdresse({ personne: ref, fiche: 1 });
  suivreFiche();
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
    peindre(branches);
  } catch (erreur) { signaler(erreur.message, true); }
}

async function suivreFiche() {
  const adresse = lireAdresse(), ref = adresse.get('personne');
  if (!adresse.has('fiche') || !ref) { $('#panneau').classList.remove('ouvert'); return; }
  try {
    const fiche = await lire(`/api/personnes/${encodeURIComponent(ref)}`);
    if (lireAdresse().get('personne') === ref) panneau.montrer(fiche);
  } catch (erreur) { signaler(erreur.message, true); }
}

async function suivreAdresse() {
  montrerCommandes();
  await remplir();
  await suivreListe();
}

$('#fermer-liste').onclick = () => refermer($('#liste'), () => { changerAdresse({ liste: null }); return suivreListe(); });
$('#comparer').onclick = () => { changerAdresse({ comparer: comparer() ? null : 1 }); suivreAdresse(); };

// --- Démarrage ---

poserPictos();
activerOndulations();
activerReplis();
activerBalayage();
preparerRecherche(surPersonne);
try {
  const etat = await lire('/api/etat');
  reprendreSession(etat.session, signaler);
  montrerEtat(etat);
  if (etat.base) {
    definirBranches(etat.branches);
    const choix = [['', 'Toutes'], ...etat.branches.map((b) => [b.id, nomBranche(b.id)]), ...(etat.jonction ? [[0, 'Commune']] : [])];
    $('#branches').append(...choix.map(([id, nom]) => creer('button', { type: 'button', dataset: { branche: id }, textContent: nom, onclick: () => { changerAdresse({ branche: String(id) }); suivreAdresse(); } })));
    $('.place-legende').replaceChildren(legende(etat.jonction, true));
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
