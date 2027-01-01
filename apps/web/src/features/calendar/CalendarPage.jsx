import { useState } from "react";
import { useApiMutation } from "../../api/queries.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import Icon from "../../app/Icon.jsx";
import PageHeader from "../../components/PageHeader.jsx";
import EmptyState from "../../components/EmptyState.jsx";
import { calendarApi, calendarKey, useCalendar } from "./api.js";
import HolidayForm from "./HolidayForm.jsx";
import {
  WEEKDAYS,
  WEEK_ORDER,
  addMonths,
  dayLabel,
  holidayOn,
  monthGrid,
  monthLabel,
  openDays,
  weekdayOf,
} from "./dates.js";
import "./calendar.css";

const SCHEDULE_KEYS = [calendarKey, ["automations"], ["timetable"]];

/** "Mon, 4 Jan 2027" or "Mon, 4 Jan 2027 – Fri, 8 Jan 2027". */
const holidayDates = (h) =>
  h.starts_on === h.ends_on ? dayLabel(h.starts_on) : `${dayLabel(h.starts_on)} – ${dayLabel(h.ends_on)}`;

function MonthGrid({ month, calendar, selected, onPick }) {
  return (
    <div className="month" role="group" aria-label={monthLabel(month)}>
      {WEEK_ORDER.map((d) => (
        <span key={d} className="month__weekday" aria-hidden="true">
          {WEEKDAYS[d].slice(0, 3)}
        </span>
      ))}
      {monthGrid(month).map((day) => {
        const holiday = holidayOn(calendar.holidays, day);
        const closed = !calendar.school_days.includes(weekdayOf(day));
        const state = holiday ? holiday.name : closed ? "Closed" : "Open";
        const classes = [
          "month__day",
          !day.startsWith(month) && "is-outside",
          holiday ? "is-holiday" : closed && "is-closed",
          day === calendar.today.day && "is-today",
          selected && day >= selected.starts_on && day <= (selected.ends_on || selected.starts_on) && "is-picked",
        ];
        const inside = (
          <>
            <span className="month__number">{Number(day.slice(8))}</span>
            {holiday && <span className="month__name">{holiday.name}</span>}
          </>
        );
        const props = { className: classes.filter(Boolean).join(" "), title: `${dayLabel(day)}: ${state}` };
        return onPick ? (
          <button
            key={day}
            type="button"
            {...props}
            aria-label={`${dayLabel(day)}, ${state}`}
            onClick={() => onPick(day, holiday)}
          >
            {inside}
          </button>
        ) : (
          <div key={day} {...props}>
            {inside}
          </div>
        );
      })}
    </div>
  );
}

function SchoolDays({ calendar, editable }) {
  const save = useApiMutation(calendarApi.setSchoolDays, { invalidate: SCHEDULE_KEYS, success: "School days saved" });
  const days = calendar.school_days;
  const toggle = (d) => {
    const open = days.includes(d);
    if (open && !window.confirm(`Close the school on ${WEEKDAYS[d]}s? Automations won't run on that day.`)) return;
    save.mutate(open ? days.filter((x) => x !== d) : [...days, d].sort());
  };
  return (
    <div className="card">
      <div className="card__head">
        <div>
          <h2>School days</h2>
          <p>The days the school is open every week</p>
        </div>
      </div>
      <div className="day-toggles">
        {WEEK_ORDER.map((d) => (
          <button
            key={d}
            type="button"
            className={`day-toggle ${days.includes(d) ? "is-on" : ""}`}
            aria-pressed={days.includes(d)}
            aria-label={WEEKDAYS[d]}
            title={`${WEEKDAYS[d]}: ${days.includes(d) ? "open" : "closed"}`}
            disabled={!editable || save.isPending || (days.length === 1 && days.includes(d))}
            onClick={() => toggle(d)}
          >
            {WEEKDAYS[d].slice(0, 3)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** When the school is open: weekly school days and holidays. Automations, the briefing and the timetable follow it. */
export default function CalendarPage() {
  const { can } = useAuth();
  const { data: calendar, error } = useCalendar();
  const [shownMonth, setMonth] = useState(null);
  const [editing, setEditing] = useState(null); // a holiday, or a new one with no id
  const canWrite = can("classes:write");

  const remove = useApiMutation(calendarApi.remove, { invalidate: SCHEDULE_KEYS, success: "Holiday removed" });
  const addNational = useApiMutation(calendarApi.addNational, {
    invalidate: SCHEDULE_KEYS,
    success: ({ added }) =>
      added.length ? `Added ${added.length} national holidays` : "The national holidays are already in the calendar",
  });

  if (!calendar) {
    return (
      <section className="section">
        <PageHeader icon="calendar" tone="teal" title="School calendar" />
        <div className="card empty-card">{error ? error.message : "Loading…"}</div>
      </section>
    );
  }

  const { today } = calendar;
  const month = shownMonth ?? today.day.slice(0, 7);
  const year = Number(month.slice(0, 4));
  const ofYear = calendar.holidays.filter((h) => h.starts_on <= `${year}-12-31` && h.ends_on >= `${year}-01-01`);
  const next = calendar.holidays.find((h) => h.starts_on > today.day);

  return (
    <section className="section">
      <PageHeader
        icon="calendar"
        tone="teal"
        title="School calendar"
        subtitle="School days and holidays. Reminders, the morning briefing and the timetable follow this calendar."
      >
        {canWrite && (
          <button
            type="button"
            className="btn primary"
            onClick={() => setEditing({ name: "", starts_on: today.day, ends_on: "" })}
          >
            <Icon name="plus" size={17} strokeWidth={2} /> Add a holiday
          </button>
        )}
      </PageHeader>

      <div className={`today-strip ${today.open ? "is-open" : "is-closed"}`}>
        <span className="today-strip__dot" aria-hidden="true" />
        <strong>{today.open ? "The school is open today" : `The school is closed today: ${today.reason}`}</strong>
        <span>{dayLabel(today.day)}</span>
        {next && (
          <span className="today-strip__next">
            Next holiday: <b>{next.name}</b>, {holidayDates(next)}
          </span>
        )}
      </div>

      <div className="calendar-layout">
        <div className="card">
          <div className="month__head">
            <button
              type="button"
              className="icon-button"
              aria-label="Previous month"
              onClick={() => setMonth(addMonths(month, -1))}
            >
              <span className="flip">
                <Icon name="chevronRight" size={18} />
              </span>
            </button>
            <div>
              <h2>{monthLabel(month)}</h2>
              <p className="muted">{openDays(month, calendar)} school days</p>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Next month"
              onClick={() => setMonth(addMonths(month, 1))}
            >
              <Icon name="chevronRight" size={18} />
            </button>
            {month !== today.day.slice(0, 7) && (
              <button type="button" className="btn link month__today" onClick={() => setMonth(null)}>
                Back to today
              </button>
            )}
          </div>
          <MonthGrid
            month={month}
            calendar={calendar}
            selected={editing}
            onPick={
              canWrite ? (day, holiday) => setEditing(holiday ?? { name: "", starts_on: day, ends_on: "" }) : null
            }
          />
          <div className="month__legend" aria-hidden="true">
            <span className="is-open">Open</span>
            <span className="is-closed">Closed every week</span>
            <span className="is-holiday">Holiday</span>
          </div>
        </div>

        <div className="calendar-side">
          {editing && (
            <HolidayForm
              key={editing.id ?? editing.starts_on}
              holiday={editing}
              invalidate={SCHEDULE_KEYS}
              onClose={() => setEditing(null)}
            />
          )}
          <SchoolDays calendar={calendar} editable={canWrite} />
          <div className="card">
            <div className="card__head">
              <div>
                <h2>Holidays in {year}</h2>
                {canWrite && <p>Eid and other moon dates: add them when they are announced</p>}
              </div>
            </div>
            {ofYear.length ? (
              <ul className="holiday-list">
                {ofYear.map((h) => (
                  <li key={h.id} className={h.ends_on < today.day ? "is-past" : ""}>
                    <span className="holiday-list__date" aria-hidden="true">
                      <b>{Number(h.starts_on.slice(8))}</b>
                      {monthLabel(h.starts_on.slice(0, 7)).slice(0, 3)}
                    </span>
                    <div>
                      <strong>{h.name}</strong>
                      <span className="muted">{holidayDates(h)}</span>
                    </div>
                    {canWrite && (
                      <div className="holiday-list__actions">
                        <button
                          type="button"
                          className="btn link"
                          aria-label={`Edit ${h.name}`}
                          onClick={() => setEditing(h)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="icon-btn-danger"
                          aria-label={`Remove ${h.name}`}
                          title="Remove holiday"
                          onClick={() => {
                            if (!window.confirm(`Remove ${h.name}? The school will count as open then.`)) return;
                            remove.mutate(h.id);
                            if (editing?.id === h.id) setEditing(null);
                          }}
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon="calendar" title={`No holidays in ${year} yet`}>
                {canWrite ? "Add your own, or start with the national holidays." : "The office adds them here."}
              </EmptyState>
            )}
            {canWrite && (
              <button
                type="button"
                className="btn ghost small holiday-list__national"
                disabled={addNational.isPending}
                onClick={() => addNational.mutate(year)}
              >
                Add Pakistan&apos;s national holidays for {year}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
