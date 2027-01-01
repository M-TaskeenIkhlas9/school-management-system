import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useApiMutation, useTeachers } from "../../api/queries.js";
import { fullName } from "../../lib/format.js";
import Icon from "../../app/Icon.jsx";
import EmptyState from "../../components/EmptyState.jsx";
import { dayLabel } from "../calendar/dates.js";
import { timetableApi, timetableKey } from "./api.js";
import { rankTeachers } from "./week.js";

const QUICK_PICKS = 3;

function CoverLesson({ lesson, onAssign, onRemove, busy }) {
  const ranked = rankTeachers(lesson.free, lesson.subject);
  return (
    <li className={`cover-lesson ${lesson.cover ? "is-covered" : ""}`}>
      <div className="cover-lesson__when">
        <strong>{lesson.period.name}</strong>
        <span>
          {lesson.period.starts_at}–{lesson.period.ends_at}
        </span>
      </div>
      <div className="cover-lesson__what">
        <strong>{lesson.class_name}</strong>
        <span>{lesson.subject}</span>
      </div>
      <div className="cover-lesson__who">
        {lesson.cover ? (
          <>
            <span className="badge success">{lesson.cover.teacher_name}</span>
            <button type="button" className="btn link" disabled={busy} onClick={() => onRemove(lesson.cover.id)}>
              Change
            </button>
          </>
        ) : ranked.length ? (
          <>
            {ranked.slice(0, QUICK_PICKS).map((t) => (
              <button
                key={t.id}
                type="button"
                className="cover-pick"
                disabled={busy}
                title={`${t.subject ? `${t.subject}, ` : ""}${t.lessons_that_day} lessons that day`}
                onClick={() => onAssign(lesson.id, t.id)}
              >
                {t.name}
                {t.teaches_it && <span>same subject</span>}
              </button>
            ))}
            {ranked.length > QUICK_PICKS && (
              <select
                value=""
                aria-label={`Someone else for ${lesson.class_name}, ${lesson.period.name}`}
                disabled={busy}
                onChange={(e) => onAssign(lesson.id, Number(e.target.value))}
              >
                <option value="">Someone else…</option>
                {ranked.slice(QUICK_PICKS).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.lessons_that_day} that day)
                  </option>
                ))}
              </select>
            )}
          </>
        ) : (
          <span className="danger-text">Nobody is free in this period</span>
        )}
      </div>
    </li>
  );
}

/** A teacher is away: give each of their lessons that day to someone who is free. */
export default function CoverPanel({ today, schoolName }) {
  const { data: teachers = [] } = useTeachers();
  const [day, setDay] = useState(today);
  const [teacherId, setTeacherId] = useState("");

  const { data: plan, error } = useQuery({
    queryKey: [...timetableKey, "cover", day, teacherId],
    queryFn: () => timetableApi.coverPlan(day, teacherId),
    enabled: Boolean(day && teacherId),
  });
  const { data: covered = [] } = useQuery({
    queryKey: [...timetableKey, "cover", day],
    queryFn: () => timetableApi.coverOn(day),
    enabled: Boolean(day),
  });
  const assign = useApiMutation(timetableApi.assignCover, {
    invalidate: [timetableKey],
    success: (c) => `${c.teacher_name} covers ${c.class_name}`,
  });
  const remove = useApiMutation(timetableApi.removeCover, { invalidate: [timetableKey], success: "Cover removed" });
  const open = plan?.lessons.filter((l) => !l.cover).length ?? 0;

  return (
    <>
      <div className="card">
        <div className="card__head">
          <div>
            <h2>Who is away?</h2>
            <p>Covering teachers see the lesson on their dashboard and in their morning briefing</p>
          </div>
        </div>
        <div className="form-grid">
          <label>
            Day
            <input type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          <label>
            Teacher
            <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">Choose the teacher who is away</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {fullName(t)}
                  {t.subject ? ` (${t.subject})` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <p className="danger-text">{error.message}</p>}
        {plan?.closed && (
          <EmptyState icon="calendar" title={`The school is closed on ${dayLabel(day)}`}>
            {plan.closed}. No cover is needed.
          </EmptyState>
        )}
        {plan && !plan.closed && !plan.lessons.length && (
          <EmptyState icon="calendar" title="No lessons that day">
            {plan.teacher.name} has nothing in the timetable on {dayLabel(day)}.
          </EmptyState>
        )}
        {plan?.lessons.length > 0 && (
          <>
            <p className={`cover-state ${open ? "" : "is-done"}`}>
              {open
                ? `${open} of ${plan.lessons.length} lessons still need someone`
                : `All ${plan.lessons.length} lessons are covered`}
            </p>
            <ul className="cover-lessons">
              {plan.lessons.map((lesson) => (
                <CoverLesson
                  key={lesson.id}
                  lesson={lesson}
                  busy={assign.isPending || remove.isPending}
                  onAssign={(lesson_id, teacher_id) => assign.mutate({ day, lesson_id, teacher_id })}
                  onRemove={(id) => remove.mutate(id)}
                />
              ))}
            </ul>
          </>
        )}
      </div>

      {covered.length > 0 && (
        <div className="card print-area">
          <div className="card__head">
            <div>
              <h2>Cover on {dayLabel(day)}</h2>
              <p className="print-only">{schoolName}</p>
            </div>
            <button type="button" className="btn ghost small no-print" onClick={() => window.print()}>
              Print for the staff room
            </button>
          </div>
          <div className="week-scroll">
            <table>
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Class</th>
                  <th>Subject</th>
                  <th>Away</th>
                  <th>Covered by</th>
                  <th className="no-print">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {covered.map((c) => (
                  <tr key={c.id}>
                    <td className="nowrap">
                      {c.period.name} <span className="muted">{c.period.starts_at}</span>
                    </td>
                    <td>{c.class_name}</td>
                    <td>{c.subject}</td>
                    <td>{c.away_name ?? "—"}</td>
                    <td>
                      <strong>{c.teacher_name}</strong>
                    </td>
                    <td className="no-print">
                      <button
                        type="button"
                        className="icon-btn-danger"
                        aria-label={`Remove cover for ${c.class_name}, ${c.period.name}`}
                        title="Remove cover"
                        onClick={() => remove.mutate(c.id)}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
