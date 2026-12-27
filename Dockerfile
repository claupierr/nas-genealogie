# Généalogie : image du serveur. Les .ged et les bases restent dehors (dossier gedcom, volume /app/data), jamais dans l'image.
FROM python:3.14-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
 && useradd --uid 1000 --no-create-home genealogie \
 && install -d -o genealogie -g genealogie -m 750 data
COPY . .
USER genealogie
VOLUME /app/data
EXPOSE 8103
HEALTHCHECK --interval=60s --timeout=5s --start-period=20s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8103/sante', timeout=4)"]
CMD ["python", "-m", "uvicorn", "principal:app", "--app-dir", "serveur", "--host", "0.0.0.0", "--port", "8103", "--no-server-header"]
