from __future__ import annotations

import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

APP_TZ = ZoneInfo(os.getenv("APP_TIMEZONE", "Europe/Berlin"))
WEEKLY_TARGET_SECONDS = 40 * 60 * 60
DATABASE_PATH = Path(os.getenv("DATABASE_PATH", "/data/timetracker.db"))
FRONTEND_DIST_DIR = Path(os.getenv("FRONTEND_DIST_DIR", "/app/frontend-dist"))

app = FastAPI(title="TimeTracker API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "*").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def to_utc_iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_datetime(value: str | datetime) -> datetime:
    if isinstance(value, datetime):
        parsed = value
    else:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=APP_TZ)
    return parsed.astimezone(timezone.utc)


def parse_date_param(value: str | None) -> date:
    if not value:
        raise HTTPException(status_code=422, detail="date query parameter is required in YYYY-MM-DD format")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise HTTPException(status_code=422, detail="date must be in YYYY-MM-DD format")
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="date must be in YYYY-MM-DD format") from exc


def local_date(value: datetime | None = None):
    return (value or utc_now()).astimezone(APP_TZ).date()


def day_bounds(day) -> tuple[datetime, datetime]:
    start = datetime.combine(day, time.min, tzinfo=APP_TZ)
    end = start + timedelta(days=1)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc)


def week_bounds(day=None) -> tuple[datetime, datetime]:
    current = day or local_date()
    monday = current - timedelta(days=current.weekday())
    start = datetime.combine(monday, time.min, tzinfo=APP_TZ)
    end = start + timedelta(days=7)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc)


def overlap_seconds(start: datetime, end: datetime, window_start: datetime, window_end: datetime) -> int:
    overlap_start = max(start, window_start)
    overlap_end = min(end, window_end)
    if overlap_end <= overlap_start:
        return 0
    return int((overlap_end - overlap_start).total_seconds())


@contextmanager
def get_db():
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with get_db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS time_blocks (
                id TEXT PRIMARY KEY,
                start_time TEXT NOT NULL,
                end_time TEXT,
                note TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_time_blocks_start ON time_blocks(start_time)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_time_blocks_end ON time_blocks(end_time)")


@app.on_event("startup")
def on_startup() -> None:
    init_db()


class TimeBlockCreate(BaseModel):
    start_time: str
    end_time: str | None = None
    note: str = Field(default="", max_length=500)

    @field_validator("end_time")
    @classmethod
    def empty_end_time_to_none(cls, value: str | None) -> str | None:
        return value or None


class TimeBlockUpdate(BaseModel):
    start_time: str
    end_time: str | None = None
    note: str = Field(default="", max_length=500)

    @field_validator("end_time")
    @classmethod
    def empty_end_time_to_none(cls, value: str | None) -> str | None:
        return value or None


class TimeBlockResponse(BaseModel):
    id: str
    start_time: str
    end_time: str | None
    duration: int
    note: str
    created_at: str
    updated_at: str
    is_running: bool


def row_to_block(row: sqlite3.Row, now: datetime | None = None) -> TimeBlockResponse:
    current = now or utc_now()
    start = parse_datetime(row["start_time"])
    end = parse_datetime(row["end_time"]) if row["end_time"] else current
    duration = max(0, int((end - start).total_seconds()))
    return TimeBlockResponse(
        id=row["id"],
        start_time=row["start_time"],
        end_time=row["end_time"],
        duration=duration,
        note=row["note"] or "",
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        is_running=row["end_time"] is None,
    )


def validate_block(start_time: datetime, end_time: datetime | None) -> None:
    if end_time is not None and end_time <= start_time:
        raise HTTPException(status_code=422, detail="end_time must be after start_time")


def fetch_blocks(conn: sqlite3.Connection, start: datetime | None = None, end: datetime | None = None) -> list[sqlite3.Row]:
    if start and end:
        return conn.execute(
            """
            SELECT * FROM time_blocks
            WHERE start_time < ? AND COALESCE(end_time, ?) > ?
            ORDER BY start_time DESC
            """,
            (to_utc_iso(end), to_utc_iso(utc_now()), to_utc_iso(start)),
        ).fetchall()
    return conn.execute("SELECT * FROM time_blocks ORDER BY start_time DESC").fetchall()


def active_row(conn: sqlite3.Connection) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM time_blocks WHERE end_time IS NULL ORDER BY start_time DESC LIMIT 1").fetchone()


def summarize_day(conn: sqlite3.Connection, day) -> dict[str, Any]:
    start, end = day_bounds(day)
    rows = fetch_blocks(conn, start, end)
    now = utc_now()
    total = sum(overlap_seconds(parse_datetime(r["start_time"]), parse_datetime(r["end_time"]) if r["end_time"] else now, start, end) for r in rows)
    return {
        "date": day.isoformat(),
        "duration": total,
        "blocks": [row_to_block(r, now) for r in rows],
    }


def summarize_week(conn: sqlite3.Connection, day=None) -> dict[str, Any]:
    current = day or local_date()
    monday = current - timedelta(days=current.weekday())
    week_start, week_end = week_bounds(current)
    rows = fetch_blocks(conn, week_start, week_end)
    now = utc_now()
    days = []
    total = 0
    for offset in range(7):
        date_value = monday + timedelta(days=offset)
        start, end = day_bounds(date_value)
        seconds = sum(overlap_seconds(parse_datetime(r["start_time"]), parse_datetime(r["end_time"]) if r["end_time"] else now, start, end) for r in rows)
        total += seconds
        days.append({"date": date_value.isoformat(), "duration": seconds, "is_workday": offset < 5})
    return {
        "week_start": monday.isoformat(),
        "week_end": (monday + timedelta(days=6)).isoformat(),
        "target": WEEKLY_TARGET_SECONDS,
        "duration": total,
        "difference": total - WEEKLY_TARGET_SECONDS,
        "days": days,
    }


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "timezone": str(APP_TZ)}


@app.get("/api/summary")
def summary(date: str | None = Query(default=None)) -> dict[str, Any]:
    selected_date = parse_date_param(date) if date is not None else None
    with get_db() as conn:
        active = active_row(conn)
        payload = {
            "active_block": row_to_block(active) if active else None,
            "today": summarize_day(conn, local_date()),
            "week": summarize_week(conn, selected_date),
        }
        if selected_date is not None:
            payload["selected_day"] = summarize_day(conn, selected_date)
        return payload


@app.get("/api/day")
def day_summary(date: str | None = Query(default=None)) -> dict[str, Any]:
    requested_date = parse_date_param(date)
    with get_db() as conn:
        return summarize_day(conn, requested_date)


@app.get("/api/week")
def week_summary(date: str | None = Query(default=None)) -> dict[str, Any]:
    requested_date = parse_date_param(date)
    with get_db() as conn:
        return summarize_week(conn, requested_date)


@app.post("/api/start", response_model=TimeBlockResponse, status_code=status.HTTP_201_CREATED)
def start_timer() -> TimeBlockResponse:
    with get_db() as conn:
        active = active_row(conn)
        if active:
            return row_to_block(active)
        now = utc_now()
        block_id = str(uuid4())
        now_iso = to_utc_iso(now)
        conn.execute(
            "INSERT INTO time_blocks (id, start_time, end_time, note, created_at, updated_at) VALUES (?, ?, NULL, '', ?, ?)",
            (block_id, now_iso, now_iso, now_iso),
        )
        row = conn.execute("SELECT * FROM time_blocks WHERE id = ?", (block_id,)).fetchone()
        return row_to_block(row)


@app.post("/api/stop", response_model=TimeBlockResponse)
def stop_timer() -> TimeBlockResponse:
    with get_db() as conn:
        active = active_row(conn)
        if not active:
            raise HTTPException(status_code=404, detail="No running time block")
        now_iso = to_utc_iso(utc_now())
        conn.execute("UPDATE time_blocks SET end_time = ?, updated_at = ? WHERE id = ?", (now_iso, now_iso, active["id"]))
        row = conn.execute("SELECT * FROM time_blocks WHERE id = ?", (active["id"],)).fetchone()
        return row_to_block(row)


@app.get("/api/blocks", response_model=list[TimeBlockResponse])
def list_blocks(
    start: str | None = Query(default=None),
    end: str | None = Query(default=None),
) -> list[TimeBlockResponse]:
    start_dt = parse_datetime(start) if start else None
    end_dt = parse_datetime(end) if end else None
    with get_db() as conn:
        return [row_to_block(row) for row in fetch_blocks(conn, start_dt, end_dt)]


@app.post("/api/blocks", response_model=TimeBlockResponse, status_code=status.HTTP_201_CREATED)
def create_block(payload: TimeBlockCreate) -> TimeBlockResponse:
    start_time = parse_datetime(payload.start_time)
    end_time = parse_datetime(payload.end_time) if payload.end_time else None
    validate_block(start_time, end_time)
    if end_time is None:
        with get_db() as conn:
            if active_row(conn):
                raise HTTPException(status_code=409, detail="A time block is already running")
    now_iso = to_utc_iso(utc_now())
    block_id = str(uuid4())
    with get_db() as conn:
        conn.execute(
            "INSERT INTO time_blocks (id, start_time, end_time, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (block_id, to_utc_iso(start_time), to_utc_iso(end_time) if end_time else None, payload.note.strip(), now_iso, now_iso),
        )
        row = conn.execute("SELECT * FROM time_blocks WHERE id = ?", (block_id,)).fetchone()
        return row_to_block(row)


@app.put("/api/blocks/{block_id}", response_model=TimeBlockResponse)
def update_block(block_id: str, payload: TimeBlockUpdate) -> TimeBlockResponse:
    start_time = parse_datetime(payload.start_time)
    end_time = parse_datetime(payload.end_time) if payload.end_time else None
    validate_block(start_time, end_time)
    with get_db() as conn:
        row = conn.execute("SELECT * FROM time_blocks WHERE id = ?", (block_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Time block not found")
        if end_time is None:
            active = active_row(conn)
            if active and active["id"] != block_id:
                raise HTTPException(status_code=409, detail="A different time block is already running")
        now_iso = to_utc_iso(utc_now())
        conn.execute(
            "UPDATE time_blocks SET start_time = ?, end_time = ?, note = ?, updated_at = ? WHERE id = ?",
            (to_utc_iso(start_time), to_utc_iso(end_time) if end_time else None, payload.note.strip(), now_iso, block_id),
        )
        updated = conn.execute("SELECT * FROM time_blocks WHERE id = ?", (block_id,)).fetchone()
        return row_to_block(updated)


@app.delete("/api/blocks/{block_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response, response_model=None)
def delete_block(block_id: str):
    with get_db() as conn:
        result = conn.execute("DELETE FROM time_blocks WHERE id = ?", (block_id,))
        if result.rowcount == 0:
            raise HTTPException(status_code=404, detail="Time block not found")


@app.get("/api/history")
def history(weeks: int = Query(default=8, ge=1, le=52)) -> dict[str, Any]:
    today = local_date()
    current_monday = today - timedelta(days=today.weekday())
    with get_db() as conn:
        items = []
        for index in range(weeks):
            day = current_monday - timedelta(days=7 * index)
            items.append(summarize_week(conn, day))
        return {"weeks": items}

if (FRONTEND_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST_DIR / "assets"), name="assets")


def frontend_index() -> FileResponse:
    index_file = FRONTEND_DIST_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="Frontend build not found")
    return FileResponse(index_file)


@app.get("/", include_in_schema=False)
def serve_frontend_root() -> FileResponse:
    return frontend_index()


@app.get("/{path:path}", include_in_schema=False)
def serve_spa_fallback(path: str) -> FileResponse:
    if path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not found")

    frontend_root = FRONTEND_DIST_DIR.resolve()
    requested_file = (frontend_root / path).resolve()
    if requested_file.is_file() and requested_file.is_relative_to(frontend_root):
        return FileResponse(requested_file)
    return frontend_index()
