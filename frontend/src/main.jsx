import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarDays, Clock3, History, NotebookPen, Pencil, Plus, Trash2 } from 'lucide-react';
import './styles.css';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';
const TARGET_SECONDS = 40 * 60 * 60;
const TZ = 'Europe/Berlin';

function formatDuration(seconds, compact = false) {
  const sign = seconds < 0 ? '-' : '';
  const total = Math.abs(Math.round(seconds));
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

function formatTime(value) {
  if (!value) return 'läuft';
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatDate(value, weekday = false) {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: TZ,
    weekday: weekday ? 'short' : undefined,
    day: '2-digit',
    month: '2-digit',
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

const emptyForm = () => ({
  id: null,
  start_time: toDateTimeLocal(new Date()),
  end_time: toDateTimeLocal(new Date()),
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
        Start
        <input type="datetime-local" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} required />
      </label>
      <label>
        Ende
        <input type="datetime-local" value={form.end_time || ''} onChange={(e) => setForm({ ...form, end_time: e.target.value })} required />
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
  const [summary, setSummary] = useState(null);
  const [history, setHistory] = useState([]);
  const [form, setForm] = useState(emptyForm());
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(Date.now());

  const refresh = async () => {
    const [summaryData, historyData] = await Promise.all([api('/summary'), api('/history?weeks=10')]);
    setSummary(summaryData);
    setHistory(historyData.weeks || []);
  };

  useEffect(() => {
    refresh().catch((err) => setError(err.message)).finally(() => setLoading(false));
    const poll = setInterval(() => refresh().catch((err) => setError(err.message)), 30000);
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(timer);
    };
  }, []);

  const activeDuration = useMemo(() => {
    if (!summary?.active_block) return 0;
    return Math.max(0, Math.floor((tick - new Date(summary.active_block.start_time).getTime()) / 1000));
  }, [summary?.active_block, tick]);

  const todayDuration = useMemo(() => {
    if (!summary) return 0;
    const activeId = summary.active_block?.id;
    const activeInToday = summary.today.blocks?.some((block) => block.id === activeId);
    if (!activeInToday) return summary.today.duration;
    const savedActiveDuration = summary.today.blocks.find((block) => block.id === activeId)?.duration || 0;
    return summary.today.duration - savedActiveDuration + activeDuration;
  }, [summary, activeDuration]);

  const weekDuration = useMemo(() => {
    if (!summary) return 0;
    const activeId = summary.active_block?.id;
    const activeInWeek = summary.today.blocks?.some((block) => block.id === activeId);
    if (!activeInWeek) return summary.week.duration;
    const savedActiveDuration = summary.today.blocks.find((block) => block.id === activeId)?.duration || 0;
    return summary.week.duration - savedActiveDuration + activeDuration;
  }, [summary, activeDuration]);

  const weekDiff = weekDuration - TARGET_SECONDS;
  const progress = Math.min(100, Math.round((weekDuration / TARGET_SECONDS) * 100));
  const progressTone = weekDuration > TARGET_SECONDS ? 'overtime' : weekDuration >= TARGET_SECONDS ? 'done' : 'open';

  const runAction = async (action) => {
    setError('');
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleTimer = () => runAction(() => api(summary?.active_block ? '/stop' : '/start', { method: 'POST' }));

  const submitBlock = (event) => {
    event.preventDefault();
    const payload = { start_time: form.start_time, end_time: form.end_time, note: form.note };
    runAction(async () => {
      if (form.id) {
        await api(`/blocks/${form.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/blocks', { method: 'POST', body: JSON.stringify(payload) });
      }
      setForm(emptyForm());
      setShowForm(false);
    });
  };

  const editBlock = (block) => {
    setForm({ id: block.id, start_time: toDateTimeLocal(block.start_time), end_time: toDateTimeLocal(block.end_time), note: block.note || '' });
    setShowForm(true);
  };

  const deleteBlock = (id) => {
    if (window.confirm('Diesen Zeitblock wirklich löschen?')) {
      runAction(() => api(`/blocks/${id}`, { method: 'DELETE' }));
    }
  };

  if (loading) return <main className="loading">TimeTracker wird geladen …</main>;

  return (
    <main className="app-shell">
      <section className="hero glass">
        <div className="hero-copy">
          <p className="eyebrow"><Clock3 size={18} /> Private Zeiterfassung</p>
          <h1>Arbeitszeit im Blick behalten.</h1>
          <p>Starten, stoppen, korrigieren und direkt sehen, ob die Woche im Soll liegt.</p>
        </div>
        <button className={`timer-button ${summary?.active_block ? 'stop' : 'start'}`} onClick={toggleTimer}>
          <span>{summary?.active_block ? 'Stopp' : 'Start'}</span>
          <small>{summary?.active_block ? formatDuration(activeDuration, true) : 'Neue Session'}</small>
        </button>
      </section>

      {error && <div className="error">{error}</div>}

      <section className="status-grid">
        <StatCard label="Heute gearbeitet" value={formatDuration(todayDuration)} hint="inkl. laufender Session" />
        <StatCard label="Diese Woche" value={formatDuration(weekDuration)} hint={`KW ${formatDate(summary.week.week_start)} – ${formatDate(summary.week.week_end)}`} />
        <StatCard
          label={weekDiff >= 0 ? 'Überstunden' : 'Restzeit'}
          value={formatDuration(weekDiff)}
          hint="Soll: 40 Std."
          tone={weekDiff > 0 ? 'blue' : weekDiff === 0 ? 'green' : 'yellow'}
        />
      </section>

      <section className="panel glass">
        <div className="panel-header">
          <div>
            <p className="eyebrow"><CalendarDays size={17} /> Aktuelle Woche</p>
            <h2>Fortschritt zum 40-Stunden-Ziel</h2>
          </div>
          <strong className={`pill ${progressTone}`}>{progress}%</strong>
        </div>
        <div className="progress-track"><div className={`progress-fill ${progressTone}`} style={{ width: `${progress}%` }} /></div>
        <div className="week-grid">
          {summary.week.days.map((day) => (
            <div className={`day-card ${day.is_workday ? '' : 'weekend'}`} key={day.date}>
              <span>{formatDate(day.date, true)}</span>
              <strong>{formatDuration(day.duration, true)}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="two-column">
        <div className="panel glass">
          <div className="panel-header">
            <div>
              <p className="eyebrow"><NotebookPen size={17} /> Tagesübersicht</p>
              <h2>Heutige Zeitblöcke</h2>
            </div>
            <button className="primary small" onClick={() => { setForm(emptyForm()); setShowForm(true); }}><Plus size={16} /> Zeitblock</button>
          </div>

          {showForm && <BlockForm form={form} setForm={setForm} onSubmit={submitBlock} onCancel={() => setShowForm(false)} />}

          <div className="table-wrap">
            <table>
              <thead><tr><th>Start</th><th>Ende</th><th>Dauer</th><th>Notiz</th><th></th></tr></thead>
              <tbody>
                {summary.today.blocks.length === 0 && <tr><td colSpan="5" className="empty">Noch keine Zeitblöcke für heute.</td></tr>}
                {summary.today.blocks.map((block) => (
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
            {history.map((week) => (
              <div className="history-item" key={week.week_start}>
                <div>
                  <strong>{formatDate(week.week_start)} – {formatDate(week.week_end)}</strong>
                  <span>{formatDuration(week.duration)}</span>
                </div>
                <span className={`delta ${week.difference >= 0 ? 'positive' : 'negative'}`}>{formatDuration(week.difference, true)}</span>
              </div>
            ))}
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
