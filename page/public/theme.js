/* Mode clair ou sombre (modèle de traitement_medias). Script classique, chargé dans l'en-tête avant la
   feuille de style : le mode est posé sur <html> avant le premier affichage. Sans choix de l'utilisateur,
   la page suit le réglage de l'appareil ; le bouton retient un choix propre à ce navigateur. */

(() => {
  const CLE = "theme";
  const appareil = matchMedia("(prefers-color-scheme: dark)");
  const racine = document.documentElement;

  function appliquer() {
    const choix = localStorage.getItem(CLE);
    const sombre = choix ? choix === "sombre" : appareil.matches;
    racine.dataset.theme = sombre ? "sombre" : "clair";
  }

  appliquer();
  appareil.addEventListener("change", appliquer);
  // Le choix fait dans un autre onglet vaut aussi ici.
  window.addEventListener("storage", appliquer);
  // Bouton de l'en-tête (src/noyau/theme.ts).
  window.addEventListener("basculer-theme", () => {
    localStorage.setItem(CLE, racine.dataset.theme === "sombre" ? "clair" : "sombre");
    appliquer();
  });
})();
