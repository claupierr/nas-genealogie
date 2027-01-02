# Généalogie

**Votre arbre généalogique, vivant et chez vous.** Généalogie lit les exports GEDCOM de votre logiciel et les affiche dans le navigateur :
arbre complet, constellation des ancêtres, carte des migrations, statistiques. Deux branches saisies dans deux fichiers n'en font plus
qu'une.

![Arbre d'une famille fictive : deux branches réunies](docs/arbre.png)

- Vos données restent chez vous : ni compte, ni service tiers, ni publicité. **Aucun appel extérieur**, fond de carte compris.
- Vos fichiers ne sont que lus : vous continuez à saisir dans votre logiciel, puis vous cliquez sur Rafraîchir.
- Interface en français, sur ordinateur et téléphone, en thème clair ou sombre.

> ⚠️ **Généalogie n'a pas de mot de passe** : quiconque atteint l'adresse voit et modifie tout, y compris les personnes vivantes. Elle ne
> répond donc qu'à l'ordinateur où elle est installée, sauf si vous en décidez autrement. **Ne l'exposez jamais telle quelle sur Internet.**

## Sous Windows : rien à installer

Windows 10 ou 11 (64 bits). **[Télécharger Genealogie-Windows.zip](https://github.com/claupierr/nas-genealogie/releases/latest/download/Genealogie-Windows.zip)**

1. Clic droit sur le ZIP, **Extraire tout…**
2. Copiez vos fichiers `.ged` dans le dossier **`gedcom`** (ou, pour essayer, ceux du dossier `exemples`).
3. Double-cliquez sur **Lancer Genealogie** : l'application s'ouvre dans le navigateur. Fermer la fenêtre noire l'arrête.
4. « Ouvrir la gestion des données », puis **Rafraîchir**.

« Windows a protégé votre ordinateur » : l'application n'est pas signée. « Informations complémentaires », puis « Exécuter quand même ».
Elle n'est visible que depuis ce PC. Vos `.ged` sont ailleurs ? **Changer de dossier** ouvre le réglage (`GENEALOGIE_SOURCE` dans `.env`). Pour
mettre à jour, fermez l'application et extrayez le nouveau ZIP au même endroit : fichiers, réglages et choix sont gardés. Après la version 1, les
dossiers `python`, `serveur` et `windows` ne servent plus : vous pouvez les supprimer.

## Avec Docker, en cinq minutes

Il faut [Docker](https://docs.docker.com/get-docker/) et Git.

```bash
git clone https://github.com/claupierr/nas-genealogie.git genealogie
cd genealogie
docker compose up -d
```

1. Dans votre logiciel ou site de généalogie, exportez chaque arbre au format **GEDCOM** (`.ged`), de préférence en UTF-8.
2. Copiez ces fichiers dans le dossier **`gedcom`**, un par branche de la famille.
3. Sur ce même ordinateur, ouvrez **http://localhost:8103**, puis « Ouvrir la gestion des données ».
4. Cliquez sur **Rafraîchir**. Comptez quelques secondes pour un petit arbre, quelques minutes pour 100 000 personnes.
5. Si vous avez plusieurs fichiers, les **personnes communes** probables sont proposées : confirmez-les, puis « Appliquer les choix ».

**Pas de fichier sous la main ?** Essayez avec une famille inventée : `cp exemples/*.ged gedcom/`, puis Rafraîchir. Pour passer ensuite à
vos fichiers, retirez les exemples du dossier et repartez de zéro avec `docker compose down -v && docker compose up -d`
(⚠️ `-v` efface la base et vos choix).

### Y accéder depuis un autre appareil

Après l'installation, seul l'ordinateur qui fait tourner Docker peut ouvrir l'application. Pour votre téléphone ou un serveur sans écran,
du plus sûr au moins sûr :

| Solution | À faire | Qui peut entrer |
|---|---|---|
| **[Tailscale](https://tailscale.com)** (conseillé) | sur le serveur : `sudo tailscale serve --bg 8103`, puis ouvrir l'adresse affichée. **Jamais `funnel`**, qui publie sur Internet. Le nom de la machine paraît dans un registre public de certificats | les appareils de votre réseau Tailscale |
| **Tunnel SSH** | sur votre ordinateur : `ssh -L 8103:127.0.0.1:8103 vous@serveur`, puis http://localhost:8103 | vous, tant que le tunnel est ouvert |
| **Relais avec mot de passe** (Caddy, Nginx, Authelia…) sur le même ordinateur | l'envoyer vers `127.0.0.1:8103`, en HTTPS ; dans `.env` : `GENEALOGIE_NOMS=arbre.exemple.fr` | ceux que le relais accepte |
| **Réseau local** | dans `.env` : `GENEALOGIE_ECOUTE=192.168.1.10` (l'adresse du serveur), puis ouvrir `http://192.168.1.10:8103`, y compris sur le serveur : `localhost` ne répond plus | **tous les appareils du réseau**, invités et objets connectés compris |

Après un changement dans `.env` (à créer à côté de `docker-compose.yml`, modèle : `.env.example`) : `docker compose up -d`.

⚠️ Un port ouvert par Docker **passe outre le pare-feu `ufw`** : n'indiquez jamais `0.0.0.0`, ni l'adresse publique d'un serveur loué.

**Vous veniez de la v1 ?** Elle répondait à tout le réseau ; la v2 ne répond plus qu'à l'ordinateur lui-même. Choisissez une solution ci-dessus.

## Ce que l'on peut faire

| Écran | Contenu |
|---|---|
| **Arbre** | tous les ancêtres et tous les descendants d'une personne, sur tout l'écran ; à la demande, conjoints, fratrie et cousins jusqu'au 5e degré ; lien entre deux personnes, étape par étape, par chaque branche qui les relie ; parents apparentés et coefficient de consanguinité ; fiche complète avec sources et notes |
| **Constellation** | graphe des ascendants ou des descendants, tracé comme un plan de métro : traits coudés à 0, 45 ou 90°, bulles selon la taille de chaque lignée ; se déplace, se zoome et se tourne ; choisir un ancêtre montre toutes les lignées qui y mènent |
| **Carte** | déplacements attestés d'une commune à l'autre ; naissances et décès de chaque lieu ; lieux douteux à vérifier |
| **Statistiques** | la lignée d'une personne ou toute la base : prénoms, noms, métiers, lieux ; évolution de l'âge au décès, de l'âge au mariage, du nombre d'enfants, de la mortalité infantile et des domaines d'activité ; chaque nombre ouvre la liste des personnes comptées |
| **Gestion des données** | fichiers et branches, personnes communes, incohérences à corriger dans votre logiciel, réglages |

Une **période**, réglée par une barre toujours visible, décide de ce que montrent les quatre écrans. Arbre et constellation se colorent au choix :
branche familiale, génération, domaine d'activité, âge (au décès, ou aujourd'hui pour les vivants), âge au mariage, nombre d'enfants, taille de la fratrie, et nombre de ceux qui y ont dépassé 5 ans, consanguinité ou consanguinité transmise par les ancêtres ; le pignon de la légende change de palette. Vos réglages vous suivent d'un appareil à l'autre.

![Constellation des ascendants, colorés par branche familiale](docs/constellation.png)

![Carte : naissances et décès par lieu](docs/carte.png)

![Statistiques : évolutions sur 50 ans glissants](docs/statistiques.png)

La carte utilise les coordonnées présentes dans le fichier GEDCOM. Une commune sans position n'est pas dessinée : vous la placez dans
« Vérifier les lieux », une fois pour toutes.

## Mettre à jour son arbre

Exportez de nouveau **sous le même nom de fichier**, remplacez le fichier dans `gedcom`, puis cliquez sur Rafraîchir. Vos choix
(personnes réunies, lieux corrigés, écritures regroupées) sont gardés, même si votre logiciel a renuméroté les personnes.

## Réglages

Il n'y a rien à configurer. Au besoin, dans un fichier `.env` (modèle : `.env.example`) : le **port**, et le **dossier des `.ged`** (il
n'est que lu).

| Problème | Solution |
|---|---|
| « Dossier source illisible » ou lecture refusée | le conteneur tourne avec l'utilisateur 1000 : `chmod a+rx gedcom && chmod a+r gedcom/*.ged` |
| « Nom d'adresse inconnu » | vous passez par un nom de domaine : l'ajouter dans `.env`, `GENEALOGIE_NOMS=…` |
| « Aucun fichier .ged dans ce dossier » | l'extension doit être `.ged`, et le fichier directement dans `gedcom`, pas dans un sous-dossier |
| Une branche est annoncée disparue | un fichier a été renommé : l'application demande s'il remplace l'ancien, répondez oui pour garder vos choix |

## Mettre à jour l'application, sauvegarder

```bash
git pull && docker compose up -d --build                          # mettre à jour
docker compose exec genealogie bin/genealogie sauvegarder         # copie vérifiée de vos choix, 5 dernières gardées
docker compose cp genealogie:/app/data ./copie-genealogie         # emporter toutes les données
```

L'arbre se reconstruit depuis vos `.ged` ; seuls vos choix (`choix.sqlite`) ne se recalculent pas. Les données sont dans le volume Docker
`donnees`. ⚠️ `docker compose down -v` l'efface ; `docker compose down` le garde.

## Installer sans Docker

Pour Linux (pour Windows, prendre le ZIP ci-dessus). Il faut Git, un compilateur C (`sudo apt install build-essential`),
[Rust](https://rustup.rs) et [Deno](https://docs.deno.com/runtime/getting_started/installation/). Comptez plusieurs minutes et 2 Go de disque.

```bash
git clone https://github.com/claupierr/nas-genealogie.git genealogie && cd genealogie
(cd page && deno task construire)                                 # la page, dans web/
cargo build --release                                             # le programme
install -D target/release/genealogie bin/genealogie
bin/genealogie servir                                             # http://localhost:8103, pour cet ordinateur seulement
```

Le programme doit rester sous le dossier du projet : il y cherche la page, `.env`, `gedcom` et `data`. Pour mettre à jour : `git pull`, les
trois commandes suivantes, puis relancer. `bin/genealogie sauvegarder` copie vos choix. `--adresse` et `--port` changent l'adresse d'écoute ;
avant d'ouvrir l'application à d'autres appareils, lire [Y accéder depuis un autre appareil](#y-accéder-depuis-un-autre-appareil).

<details>
<summary>Lancer Généalogie au démarrage de Linux, avec systemd</summary>

Le dossier `systemd/` contient le service, durci (système en lecture seule sauf les données, aucune connexion vers Internet), et une
sauvegarde des choix chaque jeudi. Les chemins et l'adresse d'écoute y sont ceux du serveur de l'auteur ; ces commandes les adaptent et
réservent l'application à cet ordinateur. Le projet doit être hors de `/home`, que le service ne voit pas : par exemple `/opt/genealogie`.

```bash
cd /opt/genealogie && mkdir -p data
for u in genealogie-web.service genealogie-sauvegarde.service genealogie-sauvegarde.timer; do
  sed -e "s#/srv/data/server/genealogie#$PWD#g" -e '/^RequiresMountsFor=/d' -e 's#--adresse 0.0.0.0#--adresse 127.0.0.1#' \
      -e "s#^User=.*#User=$(id -un)#" -e "s#^Group=.*#Group=$(id -gn)#" systemd/$u | sudo tee /etc/systemd/system/$u > /dev/null
done
sudo systemctl daemon-reload && sudo systemctl enable --now genealogie-web genealogie-sauvegarde.timer
curl -s http://localhost:8103/sante        # ok
```

Pour répondre à un réseau local, changer `--adresse` et ajouter ce réseau (par exemple `192.168.1.0/24`) à `IPAddressAllow` dans
`/etc/systemd/system/genealogie-web.service`.
</details>

## Vie privée

- **Ni le serveur ni les pages n'appellent l'extérieur** : police, icônes, fond de carte et liste des communes sont livrés avec
  l'application, et une politique de sécurité stricte (`Content-Security-Policy`) interdit au navigateur d'en charger d'autres.
- **Vos fichiers ne partent pas avec le code** : git ignore `gedcom/`, `data/` et tout fichier `.ged`. Si vous proposez une modification,
  n'y mettez ni nom réel, ni capture de votre arbre.

## Contribuer

Serveur en Rust (axum, SQLite), page en React et TypeScript, construite par Vite avec Deno : ni Node ni npm à installer. Le code, les
commentaires et la documentation sont en français.

```
src/         main.rs (commandes) · serveur.rs · api/ (routes) · gedcom/ (lecture) · importation/ · rapprochement/ · calculs/ · stockage/ (SQLite)
page/src/    noyau/ · donnees/ (calculs purs) · rendu/ · gestes/ · pages/ · css/ ; construite dans web/, hors git
referentiels/  villes, pays et domaines d'activité, réunis dans le programme
tests/       API et Firefox (Python, bibliothèque standard seule), calculs de la page (Deno), sur des familles fictives
systemd/     service et sauvegarde hebdomadaire
windows/     .bat, mode d'emploi et fabrication du ZIP (compilé, essayé et publié par .github/workflows/windows.yml)
```

```bash
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
(cd page && deno task construire && deno task essayer)
cargo build --release && cd tests
GENEALOGIE_TESTS_RAPIDES=1 python3 -m unittest      # sans navigateur
python3 -m unittest                                 # tout, avec Firefox
```

Chaque fonction va dans le module de son rôle, avec des dépendances à sens unique : `pages → rendu → donnees → noyau` pour la page,
`api → importation → calculs → stockage → rapprochement → gedcom` pour le serveur.

## Licence

[MIT](LICENSE). Fournis avec l'application, sous leurs propres licences : fond de carte [Natural Earth](https://www.naturalearthdata.com/)
(domaine public) et villes [GeoNames](https://www.geonames.org/) (CC BY 4.0) ; polices Roboto et Noto Sans ; bibliothèques de la page
(`web/licences.md`, écrit à la construction) et du programme (`bin/licences.txt` du ZIP Windows). Détail du fond de carte :
[page/public/fond/ORIGINE.md](page/public/fond/ORIGINE.md).
