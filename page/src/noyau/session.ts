// Session : ce que l'on regarde et comment, gardé sur le serveur, donc commun à tous les appareils. Un changement vaut aussitôt ; il est envoyé
// peu après, et au plus tard quand on quitte l'écran ou la page.
import { envoyer } from './api.ts';
import { signaler } from './message.ts';

export type ValeursSession = Record<string, string | number | null | undefined>;

const DELAI = 500;                      // ms : les gestes continus (frise, réglettes) ne font qu'un envoi
const CLE = 'genealogie-session', PASSAGE = 10_000;  // ms : d'une page à la suivante

export const session: ValeursSession = {};
let ouverte = false, aEnvoyer: ValeursSession = {}, minuterie: ReturnType<typeof setTimeout> | undefined, enRoute: Promise<unknown> = Promise.resolve();

const abonnes = new Set<() => void>();
export function suivreSession(surChange: () => void) {
  abonnes.add(surChange);
  return () => { abonnes.delete(surChange); };
}
const publier = () => { for (const surChange of [...abonnes]) surChange(); };

// recue : celle du serveur (/api/etat). La page quittée à l'instant a pu envoyer des choix que le serveur n'avait pas encore reçus : ils passent devant.
export function ouvrirSession(recue: ValeursSession) {
  const { heure = 0, choix = {} } = JSON.parse(sessionStorage.getItem(CLE) ?? '{}');
  sessionStorage.removeItem(CLE);
  ouverte = true;
  for (const cle of Object.keys(session)) delete session[cle];
  Object.assign(session, recue, Date.now() - heure < PASSAGE ? choix : {});
  publier();
}

// On quitte l'écran : plus rien n'est retenu avant le suivant, qui relit la session une fois les derniers choix arrivés.
export function fermerSession() {
  ouverte = false;
  transmettre();
}
export const sessionTransmise = () => enRoute;

export function retenir(changements: ValeursSession) {
  const nouveaux = Object.entries(changements).filter(([cle, valeur]) => (session[cle] ?? null) !== valeur);
  if (!ouverte || !nouveaux.length) return;
  Object.assign(session, Object.fromEntries(nouveaux));
  Object.assign(aEnvoyer, Object.fromEntries(nouveaux));
  clearTimeout(minuterie);
  minuterie = setTimeout(transmettre, DELAI);
  publier();
}

function transmettre() {
  const choix = aEnvoyer;
  clearTimeout(minuterie);
  aEnvoyer = {};
  if (!Object.keys(choix).length) return;
  const envoi = envoyer('PATCH', '/api/session', choix, { keepalive: true })  // achevé même si la page se ferme
    .catch((erreur) => signaler(`Choix non enregistrés : ${erreur.message}`, true));
  enRoute = Promise.all([enRoute, envoi]);
}

// À appeler une fois, avant le premier affichage.
export function envoyerEnPartant() {
  addEventListener('pagehide', () => {
    if (Object.keys(aEnvoyer).length) sessionStorage.setItem(CLE, JSON.stringify({ heure: Date.now(), choix: aEnvoyer }));
    transmettre();
  });
}
