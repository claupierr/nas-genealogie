"""Serveur web : pages et API JSON.

L'affichage ne lit que la base ; les .ged ne sont ouverts qu'au rafraîchissement, demandé par un bouton.
Sans mot de passe : réservé au réseau privé Tailscale ; les écritures venues d'un autre site sont refusées.
"""

import mimetypes
from contextlib import asynccontextmanager
from threading import Thread

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES

import configuration
from api import carte, donnees, liens, lieux, personnes, rapprochements, regroupements, statistiques
from api.memoire import memoire
from importation.moteur import moteur


@asynccontextmanager
async def cycle_de_vie(_app):
    moteur.demarrer()
    moteur.apres_bascule = lambda: Thread(target=memoire.preparer, daemon=True).start()
    moteur.apres_bascule()
    yield


# Données sur des personnes vivantes : la page ne peut rien charger ni envoyer hors de ce serveur.
ENTETES_SECURITE = {
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; "
                               "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
}

FOND = "application/vnd.pmtiles"  # fond de carte
mimetypes.add_type(FOND, ".pmtiles")
for suffixe, nature in ((".js", "text/javascript"), (".mjs", "text/javascript"), (".css", "text/css"), (".svg", "image/svg+xml")):
    mimetypes.add_type(nature, suffixe)  # Windows les lit dans son registre, parfois faux : la page resterait blanche

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=cycle_de_vie)
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=1,
                   exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, FOND))  # lu par morceaux, déjà compressé


@app.middleware("http")
async def garde(request: Request, appel):
    if request.method not in ("GET", "HEAD") and request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
        return PlainTextResponse("Requête venue d'un autre site : refusée", status_code=403)
    reponse = await appel(request)
    reponse.headers.update(ENTETES_SECURITE)
    reponse.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api/") else "no-cache"
    return reponse


@app.get("/sante", response_class=PlainTextResponse)
def sante():
    return "ok"


for module in (personnes, liens, carte, lieux, statistiques, regroupements, donnees, rapprochements):
    app.include_router(module.routeur)

app.mount("/", StaticFiles(directory=configuration.WEB, html=True), name="web")
