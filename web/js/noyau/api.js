// Appels au serveur (même origine), en JSON. Une réponse d'erreur devient une exception portant le message du serveur.
async function appeler(chemin, options) {
  const reponse = await fetch(chemin, options);
  if (reponse.ok) return reponse.json();
  const corps = await reponse.json().catch(() => ({}));  // erreur sans corps JSON (service arrêté) : message générique ci-dessous
  throw new Error(typeof corps.detail === 'string' ? corps.detail : `Le serveur a répondu ${reponse.status}`);
}

export const lire = (chemin, signal) => appeler(chemin, { signal });

// options : celles de fetch, en plus (`keepalive`)
export const envoyer = (methode, chemin, corps, options = {}) => appeler(chemin, {
  ...options,
  method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps ?? null),
});
