# TimeTracker – Private Dockerized Work Time Tracker

A lightweight self-hosted web application for tracking daily work hours and monitoring weekly overtime.

Designed for private use inside a local network without accounts, authentication, or cloud dependencies.

---

# Features

## Time Tracking

* Large Start / Stop button
* Track working sessions in real time
* Persistent running session even after page reload
* Manual editing of time entries
* Add custom work blocks manually
* Optional notes for entries

## Daily Overview

* Total hours worked today
* List of all work sessions
* Edit or delete entries

## Weekly Overview

* Monday–Friday work week
* 40h target work time
* Remaining hours calculation
* Overtime calculation
* Weekly progress bar

## History

* Previous weeks overview
* Monthly statistics
* Overtime trends

## Technical Features

* Docker Compose deployment
* Persistent SQLite database
* Responsive UI (Desktop + Mobile)
* No login/authentication required
* Local-first architecture
* Europe/Berlin timezone support

---

# Tech Stack

## Frontend

* React + Vite
* Modern responsive UI

## Backend

* FastAPI (Python)

## Database

* SQLite

## Containerization

* Docker
* Docker Compose

---

# Project Structure

```text
timetracker/
│
├── backend/
│   ├── app/
│   ├── requirements.txt
│   ├── Dockerfile
│   └── ...
│
├── frontend/
│   ├── src/
│   ├── package.json
│   ├── Dockerfile
│   └── ...
│
├── data/
│   └── timetracker.db
│
├── docker-compose.yml
│
└── README.md
```

---

# Getting Started

## Requirements

Install:

* Docker
* Docker Compose

---

# Start the Application

Clone or create the project folder:

```bash
git clone <repo-url>
cd timetracker
```

Start the containers:

```bash
docker compose up -d --build
```

---

# Access the Application

Open in browser:

```text
http://localhost:3000
```

Or from another device in your local network:

```text
http://<YOUR_LOCAL_IP>:3000
```

Example:

```text
http://192.168.178.25:3000
```

---

# Stop the Application

```bash
docker compose down
```

---

# Persistent Data

All tracked time entries are stored persistently inside the SQLite database.

The database is mounted through a Docker volume / bind mount, so data survives:

* container restarts
* image rebuilds
* system reboots

Example storage:

```text
./data/timetracker.db
```

---

# Weekly Work Logic

## Default Work Week

* Monday → Friday
* Saturday/Sunday excluded

## Default Weekly Target

```text
40 hours
```

## Overtime Calculation

Examples:

| Worked Hours | Result        |
| ------------ | ------------- |
| 35h          | -5h remaining |
| 40h          | Goal reached  |
| 46h          | +6h overtime  |

---

# UI Concept

## Dashboard

* Large central Start/Stop button
* Live timer display
* Current session status
* Weekly progress visualization

## Color Indicators

* Yellow → below target
* Green → target reached
* Blue/Violet → overtime

---

# Example Workflow

## Start Working

Click:

```text
Start
```

Timer begins immediately.

---

## Stop Working

Click:

```text
Stop
```

Session is automatically saved.

---

## Review Week

Open weekly dashboard to see:

* worked hours
* remaining hours
* overtime balance

---

# Environment Variables

Optional `.env` example:

```env
TZ=Europe/Berlin
```

---

# Example Docker Compose

```yaml
version: "3.9"

services:
  backend:
    build: ./backend
    container_name: timetracker-backend
    volumes:
      - ./data:/data
    environment:
      - TZ=Europe/Berlin
    ports:
      - "8000:8000"

  frontend:
    build: ./frontend
    container_name: timetracker-frontend
    ports:
      - "3000:3000"
    depends_on:
      - backend
```

---

# Future Ideas

Optional future extensions:

* Export to CSV
* Vacation/sick-day tracking
* Custom target hours
* Dark mode
* Break tracking
* Charts/statistics
* Automatic backups
* PWA/mobile app support

---

# Design Philosophy

This project intentionally avoids unnecessary complexity.

No:

* user accounts
* cloud synchronization
* enterprise architecture
* external dependencies

Goal:
A fast, reliable, self-hosted time tracker for private everyday use.
