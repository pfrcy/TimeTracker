import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarDays, Clock3, History, NotebookPen, Pencil, Plus, Trash2 } from 'lucide-react';
import './styles.css';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';
const TZ = 'Europe/Berlin';

function formatDuration(seconds, compact = false) {
  const sign = seconds < 0 ? '-' : '';
  const total = Math.abs(Math.round(seconds || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (compact) return `${sign}${hours}h ${String(minutes).padStart(2, '0')}m`;
  return `${sign}${hours} Std. ${String(minutes).padStart(2, '0')} Min.`;
}

function toDateTimeLocal(value) {
  if (!value) return '';
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return parts.replace(' ', 'T');
}

function todayLocalDateString() {
  return toDateTimeLocal(new Date()).slice(0, 10);
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function localDateFromIso(value) {
  return toDateTimeLocal(value).slice(0, 10);
}

function localTimeFromIso(value) {
  return toDateTimeLocal(value).slice(11, 16);
}

function formatTime(value) {
  if (!value) return 'läuft';
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatDate(value, weekday = false, withYear = false) {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: TZ,
    weekday: weekday ? 'short' : undefined,
    day: '2-digit',
    month: '2-digit',
    year: withYear ? 'numeric' : undefined,
  }).format(new Date(`${value}T12:00:00`));
}

async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!response.ok) {
    let message = 'Unerwarteter Fehler';
    try {
      const error = await response.json();
      message = error.detail || message;
    } catch (_) {
      message = response.statusText;
    }
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

const emptyFormForDate = (date) => ({
  id: null,
  date,
  startTime: '09:00',
  endTime: '17:00',
  note: '',
});

function StatCard({ label, value, hint, tone }) {
  return (
    <div className={`stat-card ${tone || ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function BlockForm({ form, setForm, onSubmit, onCancel }) {
  return (
    <form className="entry-form" onSubmit={onSubmit}>
      <label>
        Datum
        <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
      </label>
      <label>
        Startzeit
        <input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} required />
      </label>
      <label>
        Endzeit
        <input type="time" value={form.endTime || ''} onChange={(e) => setForm({ ...form, endTime: e.target.value })} required />
      </label>
      <label className="wide">
        Notiz
        <input placeholder="z. B. Projekt, Kunde, Aufgabe" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </label>
      <div className="form-actions">
        <button type="submit" className="primary small">{form.id ? 'Speichern' : 'Hinzufügen'}</button>
        <button type="button" className="ghost small" onClick={onCancel}>Abbrechen</button>
      </div>
    </form>
  );
}

function App() {
  const [selectedDate, setSelectedDate] = useState(todayLocalDateString());
  const [summary, setSummary] = useState(null);
  const [selectedDay, setSelectedDay] = useState(null);
  const [selectedWeek, setSelectedWeek] = useState(null);
  const [history, setHistory] = useState([]);
  const [form, setForm] = useState(emptyFormForDate(selectedDate));
  const [showForm, setShowForm] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [dayLoading, setDayLoading] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(Date.now());

  const refresh = useCallback(async (date = selectedDate, options = {}) => {
    if (options.showDayLoading) setDayLoading(true);
    try {
      const [summaryData, dayData, weekData, historyData] = await Promise.all([
        api('/summary'),
        api(`/day?date=${date}`),
        api(`/week?date=${date}`),
        api('/history?weeks=10'),
      ]);
      setSummary(summaryData);
      setSelectedDay(dayData);
      setSelectedWeek(weekData);
      setHistory(historyData.weeks || []);
    } finally {
      if (options.showDayLoading) setDayLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    setError('');
    refresh(selectedDate, { showDayLoading: !initialLoading })
      .catch((err) => setError(err.message))
      .finally(() => setInitialLoading(false));
  }, [selectedDate, refresh, initialLoading]);

  useEffect(() => {
    const poll = setInterval(() => refresh(selectedDate).catch((err) => setError(err.message)), 30000);
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(timer);
    };
  }, [refresh, selectedDate]);

  const activeDuration = useMemo(() => {
    if (!summary?.active_block) return 0;
    return Math.max(0, Math.floor((tick - new Date(summary.active_block.start_time).getTime()) / 1000));
  }, [summary?.active_block, tick]);

  const durationWithLiveBlock = useCallback((daySummary) => {
    if (!daySummary || !summary?.active_block) return daySummary?.duration || 0;
    const activeId = summary.active_block.id;
    const activeBlock = daySummary.blocks?.find((block) => block.id === activeId);
    if (!activeBlock) return daySummary.duration;
    return daySummary.duration - activeBlock.duration + activeDuration;
  }, [summary?.active_block, activeDuration]);

  const todayDuration = useMemo(() => durationWithLiveBlock(summary?.today), [durationWithLiveBlock, summary?.today]);
  const selectedDayDuration = useMemo(() => durationWithLiveBlock(selectedDay), [durationWithLiveBlock, selectedDay]);

  const selectedWeekDuration = useMemo(() => {
    if (!selectedWeek) return 0;
    if (!summary?.active_block) return selectedWeek.duration;
    const activeDate = localDateFromIso(summary.active_block.start_time);
    const activeInSelectedWeek = selectedWeek.days?.some((day) => day.date === activeDate);
    if (!activeInSelectedWeek) return selectedWeek.duration;
    const savedActiveDuration = summary.today?.blocks?.find((block) => block.id === summary.active_block.id)?.duration || 0;
    return selectedWeek.duration - savedActiveDuration + activeDuration;
  }, [selectedWeek, summary?.active_block, summary?.today?.blocks, activeDuration]);

  const selectedWeekTarget = selectedWeek?.target || 40 * 60 * 60;
  const selectedWeekDiff = selectedWeekDuration - selectedWeekTarget;
  const progress = Math.min(100, Math.round((selectedWeekDuration / selectedWeekTarget) * 100));
  const progressTone = selectedWeekDuration > selectedWeekTarget ? 'overtime' : selectedWeekDuration >= selectedWeekTarget ? 'done' : 'open';
  const selectedWeekRange = selectedWeek ? `${formatDate(selectedWeek.week_start)} – ${formatDate(selectedWeek.week_end)}` : '';

  const runAction = async (action) => {
    setError('');
    try {
      await action();
      await refresh(selectedDate, { showDayLoading: true });
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleTimer = () => runAction(() => api(summary?.active_block ? '/stop' : '/start', { method: 'POST' }));

  const openCreateForm = () => {
    setForm(emptyFormForDate(selectedDate));
    setShowForm(true);
  };

  const submitBlock = (event) => {
    event.preventDefault();
    const payload = {
      start_time: `${form.date}T${form.startTime}`,
      end_time: `${form.date}T${form.endTime}`,
      note: form.note,
    };
    runAction(async () => {
      if (form.id) {
        await api(`/blocks/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/blocks', { method: 'POST', body: JSON.stringify(payload) });
      }
      setForm(emptyFormForDate(selectedDate));
      setShowForm(false);
    });
  };

  const editBlock = (block) => {
    setForm({
      id: block.id,
      date: localDateFromIso(block.start_time),
      startTime: localTimeFromIso(block.start_time),
      endTime: block.end_time ? localTimeFromIso(block.end_time) : localTimeFromIso(new Date()),
      note: block.note || '',
    });
    setShowForm(true);
  };

  const deleteBlock = (id) => {
    if (window.confirm('Diesen Zeitblock wirklich löschen?')) {
      runAction(() => api(`/blocks/${id}`, { method: 'DELETE' }));
    }
  };

  if (initialLoading) return <main className="loading">TimeTracker wird geladen …</main>;

  return (
    <main className="app-shell">
      <section className="hero glass">
        <div className="hero-copy">
          <p className="eyebrow"><Clock3 size={18} /> Private Zeiterfassung</p>
          <h1>Arbeitszeit im Blick behalten.</h1>
          <p>Starten, stoppen, korrigieren und vergangene Tage komfortabel nachpflegen.</p>
        </div>
        <button className={`timer-button ${summary?.active_block ? 'stop' : 'start'}`} onClick={toggleTimer}>
          <span>{summary?.active_block ? 'Stopp' : 'Start'}</span>
          <small>{summary?.active_block ? formatDuration(activeDuration, true) : 'Neue Session'}</small>
        </button>
      </section>

      {error && <div className="error">{error}</div>}

      <section className="status-grid">
        <StatCard label="Heute gearbeitet" value={formatDuration(todayDuration)} hint="echter heutiger Tag inkl. laufender Session" />
        <StatCard label="Ausgewählter Tag" value={formatDuration(selectedDayDuration)} hint={formatDate(selectedDate, true, true)} />
        <StatCard
          label="Ausgewählte Woche"
          value={formatDuration(selectedWeekDuration)}
          hint={`${selectedWeekRange} · ${selectedWeekDiff >= 0 ? 'Überstunden' : 'Restzeit'} ${formatDuration(selectedWeekDiff, true)}`}
          tone={selectedWeekDiff > 0 ? 'blue' : selectedWeekDiff === 0 ? 'green' : 'yellow'}
        />
      </section>

      <section className="panel glass">
        <div className="panel-header">
          <div>
            <p className="eyebrow"><CalendarDays size={17} /> Ausgewählte Woche</p>
            <h2>Fortschritt zum {formatDuration(selectedWeekTarget)}-Ziel</h2>
          </div>
          <strong className={`pill ${progressTone}`}>{progress}%</strong>
        </div>
        <div className="progress-track"><div className={`progress-fill ${progressTone}`} style={{ width: `${progress}%` }} /></div>
        <div className="week-grid">
          {selectedWeek?.days.map((day) => (
            <button
              type="button"
              className={`day-card ${day.is_workday ? '' : 'weekend'} ${day.date === selectedDate ? 'selected' : ''}`}
              key={day.date}
              onClick={() => setSelectedDate(day.date)}
            >
              <span>{formatDate(day.date, true)}</span>
              <strong>{formatDuration(day.duration, true)}</strong>
            </button>
          ))}
        </div>
      </section>

      <section className="two-column">
        <div className="panel glass">
          <div className="panel-header">
            <div>
              <p className="eyebrow"><NotebookPen size={17} /> Tagesübersicht</p>
              <h2>Zeitblöcke am {formatDate(selectedDate, false, true)}</h2>
            </div>
            <button className="primary small" onClick={openCreateForm}><Plus size={16} /> Zeitblock</button>
          </div>

          <div className="day-nav" aria-label="Tagesnavigation">
            <button className="ghost small" onClick={() => setSelectedDate(addDays(selectedDate, -1))}>← Vortag</button>
            <button className="ghost small" onClick={() => setSelectedDate(todayLocalDateString())}>Heute</button>
            <button className="ghost small" onClick={() => setSelectedDate(addDays(selectedDate, 1))}>Nächster Tag →</button>
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} />
          </div>

          {showForm && <BlockForm form={form} setForm={setForm} onSubmit={submitBlock} onCancel={() => setShowForm(false)} />}

          {dayLoading && <div className="inline-loading">Ausgewählter Tag wird geladen …</div>}

          <div className="table-wrap">
            <table>
              <thead><tr><th>Start</th><th>Ende</th><th>Dauer</th><th>Notiz</th><th></th></tr></thead>
              <tbody>
                {(selectedDay?.blocks?.length || 0) === 0 && <tr><td colSpan="5" className="empty">Keine Zeitblöcke für diesen Tag.</td></tr>}
                {selectedDay?.blocks?.map((block) => (
                  <tr key={block.id} className={block.is_running ? 'running-row' : ''}>
                    <td>{formatTime(block.start_time)}</td>
                    <td>{formatTime(block.end_time)}</td>
                    <td>{formatDuration(block.is_running ? activeDuration : block.duration, true)}</td>
                    <td>{block.note || '—'}</td>
                    <td className="row-actions">
                      <button className="icon" onClick={() => editBlock(block)} title="Bearbeiten"><Pencil size={16} /></button>
                      <button className="icon danger" onClick={() => deleteBlock(block.id)} title="Löschen"><Trash2 size={16} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel glass">
          <div className="panel-header">
            <div>
              <p className="eyebrow"><History size={17} /> Verlauf</p>
              <h2>Vergangene Wochen</h2>
            </div>
          </div>
          <div className="history-list">
            {history.map((week) => {
              const isActive = week.week_start === selectedWeek?.week_start;
              return (
                <button className={`history-item ${isActive ? 'active' : ''}`} key={week.week_start} onClick={() => setSelectedDate(week.week_start)}>
                  <div>
                    <strong>{formatDate(week.week_start)} – {formatDate(week.week_end)}</strong>
                    <span>{formatDuration(week.duration)}</span>
                  </div>
                  <span className={`delta ${week.difference >= 0 ? 'positive' : 'negative'}`}>{formatDuration(week.difference, true)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {summary?.active_block && (
        <div className="running-banner">Arbeitszeit läuft seit {formatTime(summary.active_block.start_time)} Uhr · {formatDuration(activeDuration)}</div>
      )}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
