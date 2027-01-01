import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Icon from "../../app/Icon.jsx";
import EmptyState from "../../components/EmptyState.jsx";
import { useToast } from "../../components/Toast.jsx";
import { timetableApi, timetableKey } from "./api.js";
import { addPeriod, usualDay } from "./week.js";

const LESSONS_AFFECTED = "LESSONS_AFFECTED";

/** The school day: its periods and breaks, the same for every class. */
export default function PeriodsEditor({ periods }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [list, setList] = useState(periods);
  const [busy, setBusy] = useState(false);

  const change = (index, name, value) =>
    setList((all) => all.map((p, i) => (i === index ? { ...p, [name]: value } : p)));

  const save = async (confirm = false) => {
    setBusy(true);
    try {
      const saved = await timetableApi.savePeriods(
        list.map(({ id, name, starts_at, ends_at, is_break }) => ({ id, name, starts_at, ends_at, is_break })),
        confirm
      );
      setList(saved);
      queryClient.invalidateQueries({ queryKey: timetableKey });
      toast.success("School day saved");
    } catch (err) {
      if (err.code === LESSONS_AFFECTED && window.confirm(`${err.message}. Save anyway?`)) return await save(true);
      if (err.code !== LESSONS_AFFECTED) toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!list.length) {
    return (
      <div className="card">
        <EmptyState
          icon="calendar"
          title="Set up the school day"
          action={
            <div className="form-actions">
              <button type="button" className="btn primary" onClick={() => setList(usualDay())}>
                Start with a usual day
              </button>
              <button type="button" className="btn ghost" onClick={() => setList(addPeriod([]))}>
                Start empty
              </button>
            </div>
          }
        >
          Add the periods and breaks once; every class and teacher uses them. A usual day has eight 40-minute periods
          and a break, and you can change all of it.
        </EmptyState>
      </div>
    );
  }

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="card__head">
        <div>
          <h2>The school day</h2>
          <p>Lessons stay with their period when you change its name or time</p>
        </div>
      </div>
      <ul className="period-list">
        {list.map((p, i) => (
          <li key={p.id ?? `new-${i}`} className={p.is_break ? "is-break" : ""}>
            <input
              aria-label={`Name of period ${i + 1}`}
              required
              maxLength={50}
              value={p.name}
              onChange={(e) => change(i, "name", e.target.value)}
            />
            <input
              type="time"
              aria-label={`${p.name} starts at`}
              required
              value={p.starts_at}
              onChange={(e) => change(i, "starts_at", e.target.value)}
            />
            <input
              type="time"
              aria-label={`${p.name} ends at`}
              required
              value={p.ends_at}
              onChange={(e) => change(i, "ends_at", e.target.value)}
            />
            <label className="period-list__break">
              <input type="checkbox" checked={p.is_break} onChange={(e) => change(i, "is_break", e.target.checked)} />
              Break
            </label>
            <button
              type="button"
              className="icon-btn-danger"
              aria-label={`Remove ${p.name}`}
              title="Remove"
              onClick={() => setList((all) => all.filter((_, index) => index !== i))}
            >
              <Icon name="trash" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? "Saving…" : "Save school day"}
        </button>
        <button type="button" className="btn ghost" onClick={() => setList(addPeriod)}>
          Add a period
        </button>
      </div>
    </form>
  );
}
