**Windows 10 ou 11** : télécharger `Genealogie-Windows.zip`, l'extraire (clic droit, « Extraire tout… »), puis double-cliquer sur « Lancer Genealogie ». Mode d'emploi dans `LISEZ-MOI.txt`.

## Nouveautés de la v2.0.0

- Serveur réécrit en Rust, page réécrite en React : mêmes écrans, mêmes choix, sans Python à installer. Le ZIP Windows passe de 34 à 21 Mo.
- Les demandes adressées à un nom de domaine inconnu sont refusées : un site malveillant ne peut plus lire l'arbre à travers le navigateur.

## Mettre à jour depuis la v1

Fichiers, réglages et choix sont gardés.

- **Windows** : fermer l'application, extraire le nouveau ZIP au même endroit. Les dossiers `python`, `serveur` et `windows` ne servent plus.
- ⚠️ **Docker** : `git pull && docker compose up -d --build`. L'application ne répond plus qu'à l'ordinateur qui la fait tourner ; pour l'ouvrir depuis un autre appareil, suivre « [Y accéder depuis un autre appareil](https://github.com/claupierr/nas-genealogie#y-accéder-depuis-un-autre-appareil) ». Un `docker-compose.yml` modifié à la main bloque `git pull` : noter ses changements, lancer `git checkout docker-compose.yml`, puis les reporter dans `.env`.
- **Sans Docker** : installation à refaire, voir le README ; garder le dossier `data`.
