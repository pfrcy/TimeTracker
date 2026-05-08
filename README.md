# TimeTracker – private Zeiterfassung per Docker Compose

TimeTracker ist eine kleine, moderne Web-App zur privaten Arbeitszeiterfassung im lokalen Netzwerk. Sie benötigt keinen Login, speichert alle Daten persistent in SQLite und berechnet Tages-, Wochen- sowie Über-/Minusstunden auf Basis einer 40-Stunden-Woche.

## Funktionen

- Großer Start-/Stopp-Button für laufende Zeiterfassung
- Laufende Session bleibt nach Reload sichtbar und wird vom Backend erkannt
- Tagesübersicht mit heutigen Zeitblöcken
- Manuelle Zeitblöcke hinzufügen, bearbeiten und löschen
- Optionale Notizen pro Zeitblock
- Wochenübersicht Montag bis Sonntag
- Soll-Arbeitszeit: 40 Stunden pro Woche
- Fortschrittsbalken mit farblicher Anzeige:
  - Gelb: unter Soll
  - Grün: Ziel erreicht
  - Blau/Violett: Überstunden
- Verlauf vergangener Wochen mit Wochenarbeitszeit und Differenz
- Responsive UI für Desktop und Smartphone
- Zeitzone: `Europe/Berlin`

## Projektstruktur

```text
.
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   └── main.py
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── main.jsx
│   │   └── styles.css
│   ├── Dockerfile
│   ├── index.html
│   ├── nginx.conf
│   └── package.json
├── docker-compose.yml
└── README.md
```

## Technischer Aufbau

- **Backend:** FastAPI mit SQLite
- **Frontend:** React + Vite, ausgeliefert über Nginx
- **Persistenz:** Docker Volume `timetracker-data`
- **Betrieb:** Docker Compose, keine externen Cloud-Dienste

## Installation

Voraussetzungen:

- Docker
- Docker Compose Plugin (`docker compose`)

Repository klonen oder Projektordner öffnen:

```bash
git clone <repo-url>
cd TimeTracker
```

## Startbefehl

```bash
docker compose up -d --build
```

Danach ist die App lokal erreichbar unter:

```text
http://localhost:3000
```

## Zugriff im lokalen Netzwerk

Ermittle die IP-Adresse des Hosts, auf dem Docker läuft, und öffne die App von einem anderen Gerät im selben Netzwerk:

```text
http://<DEINE_LOKALE_IP>:3000
```

Beispiel:

```text
http://192.168.178.25:3000
```

## Persistenz der Daten

Alle Zeitblöcke werden in einer SQLite-Datenbank im Docker Volume `timetracker-data` gespeichert. Dadurch bleiben Daten erhalten bei:

- Container-Neustarts
- Image-Rebuilds
- Host-Neustarts

Die Datenbank liegt im Backend-Container unter:

```text
/data/timetracker.db
```

Das Volume wird in `docker-compose.yml` definiert:

```yaml
volumes:
  timetracker-data:
```

> Hinweis: `docker compose down` entfernt die Daten nicht. Erst `docker compose down -v` löscht das Volume und damit die gespeicherten Zeiten.

## Stoppen

```bash
docker compose down
```

## Datenmodell

Zeitblöcke werden mit folgenden Feldern gespeichert und über die API ausgegeben:

- `id`
- `start_time`
- `end_time`
- `duration` (berechnet in Sekunden)
- `note`
- `created_at`
- `updated_at`

Intern speichert das Backend Zeitstempel als UTC ISO-Strings und berechnet Tages- und Wochenfenster in der Zeitzone `Europe/Berlin`.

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
