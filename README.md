# TimeTracker – private Zeiterfassung als Docker-App

TimeTracker ist eine kleine, moderne Web-App zur privaten Arbeitszeiterfassung im lokalen Netzwerk. Sie benötigt keinen Login, speichert alle Daten persistent in SQLite und berechnet Tages-, Wochen- sowie Über-/Minusstunden auf Basis einer 40-Stunden-Woche.

## Funktionen

- Großer Start-/Stopp-Button für laufende Zeiterfassung
- Laufende Session bleibt nach Reload sichtbar und wird vom Backend erkannt
- Tagesübersicht mit heutigen Zeitblöcken
- Manuelle Zeitblöcke hinzufügen, bearbeiten und löschen
- Optionale Notizen pro Zeitblock
- Wochenübersicht Montag bis Sonntag
- Soll-Arbeitszeit: 40 Stunden pro Woche
- Verlauf vergangener Wochen mit Wochenarbeitszeit und Differenz
- Responsive UI für Desktop und Smartphone
- Zeitzone: `Europe/Berlin`
- Persistenz per SQLite-Datenbank im Docker Volume

## Development vs. Production

Dieses Repository enthält zwei Betriebsarten:

| Modus | Datei | Zweck | Images |
| --- | --- | --- | --- |
| Development | `docker-compose.yml` | Lokale Entwicklung mit separatem Backend- und Frontend-Container | Wird lokal aus `backend/` und `frontend/` gebaut |
| Production | `Dockerfile` + `docker-compose.prod.yml` | Fertiges All-in-one-Image für Server/NAS | Wird aus einer Registry gepullt |

Im Produktionsbetrieb enthält ein einziges Docker-Image:

- das gebaute React/Vite-Frontend als statische Dateien,
- das FastAPI-Backend,
- API-Routen unter `/api`,
- die Browser-App direkt unter `/`,
- einen SPA-Fallback für React-Routen,
- einen Healthcheck unter `/api/health`.

Auf dem Zielsystem sind dadurch weder `npm install` noch `pip install` nötig.

## Projektstruktur

```text
.
├── .github/workflows/docker-publish.yml
├── backend/
│   ├── app/main.py
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/main.jsx
│   ├── Dockerfile
│   ├── nginx.conf
│   └── package.json
├── .dockerignore
├── Dockerfile
├── docker-compose.yml
├── docker-compose.prod.yml
└── README.md
```

## Production: Installation über fertiges Image

> Ersetze `quay.io/<namespace>/timetracker:latest` durch dein veröffentlichtes Image, z. B. `ghcr.io/<owner>/timetracker:latest` oder `quay.io/mein-namespace/timetracker:latest`.

Image laden:

```bash
docker pull quay.io/<namespace>/timetracker:latest
```

Volume für persistente SQLite-Daten anlegen:

```bash
docker volume create timetracker-data
```

Container starten:

```bash
docker run -d \
  --name timetracker \
  -p 8080:8080 \
  -v timetracker-data:/data \
  -e TZ=Europe/Berlin \
  --restart unless-stopped \
  quay.io/<namespace>/timetracker:latest
```

Danach ist die App erreichbar unter:

```text
http://localhost:8080
```

Im lokalen Netzwerk nutzt du statt `localhost` die IP-Adresse des Docker-Hosts, zum Beispiel:

```text
http://192.168.178.25:8080
```

## Production mit Docker Compose

`docker-compose.prod.yml` baut nicht lokal, sondern nutzt ein fertiges Image aus der Registry. Standardmäßig ist ein Platzhalter-Image gesetzt. Für dein eigenes Image setzt du die Umgebungsvariable `TIMETRACKER_IMAGE`.

Beispiel mit Quay:

```bash
TIMETRACKER_IMAGE=quay.io/<namespace>/timetracker:latest docker compose -f docker-compose.prod.yml up -d
```

Oder mit GHCR:

```bash
TIMETRACKER_IMAGE=ghcr.io/<owner>/timetracker:latest docker compose -f docker-compose.prod.yml up -d
```

Wenn du das Image direkt in `docker-compose.prod.yml` angepasst hast, reicht:

```bash
docker compose -f docker-compose.prod.yml up -d
```

Das Produktions-Compose enthält:

- Port-Mapping `8080:8080`,
- Volume `timetracker-data:/data`,
- `TZ=Europe/Berlin`,
- `APP_TIMEZONE=Europe/Berlin`,
- `DATABASE_PATH=/data/timetracker.db`,
- `restart: unless-stopped`.

## Persistenz und Datenbankpfad

Die SQLite-Datenbank liegt im Produktionscontainer standardmäßig unter:

```text
/data/timetracker.db
```

Der Pfad ist über die Umgebungsvariable `DATABASE_PATH` konfigurierbar. Für normale Docker-Installationen empfiehlt sich der Standardpfad `/data/timetracker.db` zusammen mit einem Docker Volume:

```bash
docker volume create timetracker-data
```

> Wichtig: `docker compose down` entfernt das Volume nicht. Erst `docker compose down -v` löscht das Volume und damit die gespeicherten Zeiten.

## Updates

Neue Version ziehen und Container neu starten:

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
```

Bei Verwendung von `TIMETRACKER_IMAGE`:

```bash
TIMETRACKER_IMAGE=quay.io/<namespace>/timetracker:latest docker compose -f docker-compose.prod.yml pull
TIMETRACKER_IMAGE=quay.io/<namespace>/timetracker:latest docker compose -f docker-compose.prod.yml up -d
```

## Backup der SQLite-Datenbank

Backup aus dem Docker Volume erstellen:

```bash
docker run --rm \
  -v timetracker-data:/data:ro \
  -v "$PWD":/backup \
  alpine \
  sh -c 'cp /data/timetracker.db /backup/timetracker-$(date +%Y%m%d-%H%M%S).db'
```

Restore in ein bestehendes Volume, wenn der Container gestoppt ist:

```bash
docker stop timetracker
```

```bash
docker run --rm \
  -v timetracker-data:/data \
  -v "$PWD":/backup \
  alpine \
  cp /backup/timetracker.db /data/timetracker.db
```

```bash
docker start timetracker
```

## Development: lokaler Build mit Docker Compose

Das bestehende Development-Setup bleibt getrennt vom Produktionssetup. Es baut Backend und Frontend lokal aus dem Source Code:

```bash
docker compose up -d --build
```

Danach ist die App lokal erreichbar unter:

```text
http://localhost:3000
```

Stoppen:

```bash
docker compose down
```

## Entwicklung ohne Docker

Backend:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
DATABASE_PATH=./timetracker.db uvicorn app.main:app --reload
```

Frontend:

```bash
cd frontend
npm install
VITE_API_BASE=http://localhost:8000/api npm run dev
```

Das Frontend verwendet standardmäßig `/api`. Für die Vite-Entwicklung gegen ein separat laufendes Backend kann `VITE_API_BASE` auf `http://localhost:8000/api` gesetzt werden.

## Lokaler Produktions-Build für Entwickler

Das All-in-one-Image kann lokal getestet werden:

```bash
docker build -t timetracker:local .
```

```bash
docker run --rm -p 8080:8080 -v timetracker-data:/data -e TZ=Europe/Berlin timetracker:local
```

## API-Überblick

- `GET /api/health` – Healthcheck
- `GET /api/summary` – aktive Session, Tages- und Wochenübersicht
- `POST /api/start` – neue Session starten oder aktive Session zurückgeben
- `POST /api/stop` – aktive Session stoppen
- `GET /api/blocks` – Zeitblöcke auflisten
- `POST /api/blocks` – manuellen Zeitblock erstellen
- `PUT /api/blocks/{id}` – Zeitblock korrigieren
- `DELETE /api/blocks/{id}` – Zeitblock löschen
- `GET /api/history?weeks=10` – Verlauf vergangener Wochen

## Registry und CI/CD

Der Workflow `.github/workflows/docker-publish.yml` baut und pusht das Produktionsimage mit Docker Buildx und `docker/build-push-action` für:

- `linux/amd64`,
- `linux/arm64`.

Tags:

- `latest` auf dem Default-Branch (`main`),
- Git Commit SHA,
- SemVer-Tags bei Git-Tags wie `v1.0.0`.

### GHCR (Standard)

Standardwerte:

- Registry: `ghcr.io`
- Image: `ghcr.io/<owner>/<repo>`

Für GHCR verwendet der Workflow automatisch `GITHUB_TOKEN`. In den Repository-Einstellungen muss unter **Actions → General → Workflow permissions** mindestens `Read and write permissions` für Packages erlaubt sein.

Optional kannst du Repository Variables setzen:

- `REGISTRY=ghcr.io`
- `IMAGE_NAME=<owner>/timetracker`

### Quay

Für Quay setze Repository Variables:

- `REGISTRY=quay.io`
- `IMAGE_NAME=<namespace>/timetracker`

Und Repository Secrets:

- `QUAY_USERNAME`
- `QUAY_TOKEN`

Danach veröffentlicht der Workflow zum Beispiel:

```text
quay.io/<namespace>/timetracker:latest
```
