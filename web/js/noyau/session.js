// Session : ce que l'on regarde et comment, gardé sur le serveur, donc commun à tous les appareils. Un changement vaut aussitôt ; il est envoyé
// peu après, et au plus tard quand la page se ferme.
import { envoyer } from './api.js';

const DELAI = 500;                      // ms : les gestes continus (frise, réglettes) ne font qu'un envoi
const CLE = 'genealogie-session', PASSAGE = 10_000;  // ms : d'un écran au suivant

export const session = {};
let ouverte = false, aEnvoyer = {}, minuterie = null, surErreur;

// recue : celle du serveur (/api/etat). L'écran quitté à l'instant a pu envoyer des choix que le serveur n'avait pas encore reçus : ils passent devant.
export function ouvrirSession(recue, signalerErreur) {
  const { heure = 0, choix = {} } = JSON.parse(sessionStorage.getItem(CLE) ?? '{}');
  sessionStorage.removeItem(CLE);
  surErreur = signalerErreur;
  ouverte = true;
  Object.assign(session, recue, Date.now() - heure < PASSAGE ? choix : {});
}

export function retenir(changements) {
  const nouveaux = Object.entries(changements).filter(([cle, valeur]) => (session[cle] ?? null) !== valeur);
  if (!ouverte || !nouveaux.length) return;
  Object.assign(session, Object.fromEntries(nouveaux));
  Object.assign(aEnvoyer, Object.fromEntries(nouveaux));
  clearTimeout(minuterie);
  minuterie = setTimeout(transmettre, DELAI);
}

async function transmettre() {
  const choix = aEnvoyer;
  aEnvoyer = {};
  if (!Object.keys(choix).length) return;
  try { await envoyer('PATCH', '/api/session', choix, { keepalive: true }); }  // achevé même si la page se ferme
  catch (erreur) { surErreur(`Choix non enregistrés : ${erreur.message}`, true); }
}

addEventListener('pagehide', () => {
  clearTimeout(minuterie);
  if (Object.keys(aEnvoyer).length) sessionStorage.setItem(CLE, JSON.stringify({ heure: Date.now(), choix: aEnvoyer }));
  transmettre();
});
