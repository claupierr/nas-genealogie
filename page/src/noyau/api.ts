// Appels au serveur (même origine), en JSON. Une réponse d'erreur devient un Refus, avec le message du serveur.
export class Refus extends Error {
  statut = 0;
}
async function appeler<T>(chemin: string, options: RequestInit): Promise<T> {
  const reponse = await fetch(chemin, options);
  if (reponse.ok) return reponse.json();
  const corps = await reponse.json().catch(() => ({}));  // erreur sans corps JSON (service arrêté) : message générique ci-dessous
  throw Object.assign(new Refus(typeof corps.detail === 'string' ? corps.detail : `Le serveur a répondu ${reponse.status}`), { statut: reponse.status });
}

export const lire = <T>(chemin: string, signal?: AbortSignal) => appeler<T>(chemin, { signal });

// options : celles de fetch, en plus (`keepalive`)
export const envoyer = <T = unknown>(methode: string, chemin: string, corps?: unknown, options: RequestInit = {}) => appeler<T>(chemin, {
  ...options,
  method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps ?? null),
});
