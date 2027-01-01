import { useState } from "react";
import { useApiMutation } from "../../api/queries.js";
import Drawer from "../../components/Drawer.jsx";
import { WEEKDAYS } from "../calendar/dates.js";
import { timetableApi, timetableKey } from "./api.js";

const described = ({ copied, without_teacher: missing }) => {
  if (!copied) return "Nothing to copy: those days are already filled";
  const lessons = `Copied ${copied} ${copied === 1 ? "lesson" : "lessons"}`;
  return missing ? `${lessons}; ${missing} need a teacher (theirs was busy)` : lessons;
};

/** Repeat one day's lessons on other days. Filled periods stay as they are. */
export default function CopyDay({ room, week, onClose }) {
  const filled = week.days.filter((d) => week.lessons.some((l) => l.weekday === d));
  const [from, setFrom] = useState(filled[0]);
  const [to, setTo] = useState([]);
  const copy = useApiMutation(timetableApi.copyDay, { invalidate: [timetableKey], success: described });
  const targets = week.days.filter((d) => d !== from);

  const submit = (e) => {
    e.preventDefault();
    copy.mutate({ classroom_id: room.id, from, to: to.filter((d) => d !== from) }, { onSuccess: onClose });
  };

  return (
    <Drawer title="Copy a day" onClose={onClose}>
      <form className="lesson-form" onSubmit={submit}>
        <div>
          <h2>Copy a day</h2>
          <p className="muted">
            {room.name}: repeat one day&apos;s lessons on other days. Periods that are already filled stay as they are.
          </p>
        </div>
        <label className="field-label">
          Copy from
          <select value={from} onChange={(e) => setFrom(Number(e.target.value))}>
            {filled.map((d) => (
              <option key={d} value={d}>
                {WEEKDAYS[d]}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="copy-days">
          <legend className="field-label">To</legend>
          {targets.map((d) => (
            <label key={d}>
              <input
                type="checkbox"
                checked={to.includes(d)}
                onChange={(e) => setTo((list) => (e.target.checked ? [...list, d] : list.filter((x) => x !== d)))}
              />
              {WEEKDAYS[d]}
            </label>
          ))}
        </fieldset>
        <div className="form-actions">
          <button type="submit" className="btn primary" disabled={copy.isPending || !to.some((d) => d !== from)}>
            {copy.isPending ? "Copying…" : "Copy lessons"}
          </button>
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Drawer>
  );
}
