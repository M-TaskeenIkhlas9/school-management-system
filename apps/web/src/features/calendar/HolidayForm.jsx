import { useState } from "react";
import { useApiMutation } from "../../api/queries.js";
import { calendarApi } from "./api.js";

/** Add or change one holiday (one day, or several in a row). */
export default function HolidayForm({ holiday, invalidate, onClose }) {
  const [form, setForm] = useState({
    name: holiday.name,
    starts_on: holiday.starts_on,
    ends_on: holiday.ends_on === holiday.starts_on ? "" : holiday.ends_on,
  });
  const save = useApiMutation(calendarApi.save, { invalidate, success: (h) => `Saved ${h.name}` });
  const field = (name) => ({ value: form[name], onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })) });

  const submit = (e) => {
    e.preventDefault();
    save.mutate({ id: holiday.id, ...form, ends_on: form.ends_on || form.starts_on }, { onSuccess: onClose });
  };

  return (
    <form className="card holiday-form" onSubmit={submit}>
      <div className="card__head">
        <h2>{holiday.id ? "Change holiday" : "Add a holiday"}</h2>
      </div>
      <label className="field-label">
        Name
        <input required maxLength={150} autoFocus placeholder="Eid-ul-Fitr" {...field("name")} />
      </label>
      <div className="holiday-form__dates">
        <label className="field-label">
          First day
          <input type="date" required {...field("starts_on")} />
        </label>
        <label className="field-label">
          <span>
            Last day <span className="label-hint">if longer</span>
          </span>
          <input type="date" min={form.starts_on} {...field("ends_on")} />
        </label>
      </div>
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save holiday"}
        </button>
        <button type="button" className="btn ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
