// Action demandée au serveur, puis relecture de la page, qu'elle ait abouti ou non.
import { tenter } from '../../noyau/message.js';

export async function agir(action, actualiser) {
  await tenter(action);
  await actualiser();
}
