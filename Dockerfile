# Généalogie : image du serveur. Les .ged et les bases restent dehors (dossier gedcom, volume /app/data), jamais dans l'image.

FROM denoland/deno:2.9.7 AS page
WORKDIR /app/page
COPY page/ ./
RUN deno task construire

FROM rust:1.100-slim-trixie AS programme
WORKDIR /app
COPY Cargo.toml Cargo.lock LICENSE ./
COPY src/ src/
COPY referentiels/ referentiels/
# Le cache garde les bibliothèques déjà compilées d'une mise à jour à l'autre
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/app/target \
    cargo build --release --locked && cp target/release/genealogie /genealogie

FROM debian:trixie-slim
WORKDIR /app
RUN useradd --uid 1000 --no-create-home genealogie && install -d -o genealogie -g genealogie -m 750 data
COPY --from=programme /genealogie bin/genealogie
COPY --from=page /app/web web
USER genealogie
VOLUME /app/data
EXPOSE 8103
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
    CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8103 && printf 'GET /sante HTTP/1.0\\r\\n\\r\\n' >&3 && grep -q '^ok' <&3"]
# 0.0.0.0 : à l'intérieur du conteneur seulement. C'est docker-compose.yml qui décide qui peut l'atteindre.
CMD ["bin/genealogie", "servir", "--adresse", "0.0.0.0", "--port", "8103"]
