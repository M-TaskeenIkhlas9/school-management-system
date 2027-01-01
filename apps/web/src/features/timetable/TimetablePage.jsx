import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useClassrooms, useCurriculum, useTeachers } from "../../api/queries.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { fullName } from "../../lib/format.js";
import PageHeader from "../../components/PageHeader.jsx";
import EmptyState from "../../components/EmptyState.jsx";
import Segmented from "../../components/Segmented.jsx";
import { useCalendar } from "../calendar/api.js";
import { weekdayOf } from "../calendar/dates.js";
import { usePeriods, useWeek } from "./api.js";
import { nextPeriod, weekSummary } from "./week.js";
import WeekGrid from "./WeekGrid.jsx";
import LessonEditor from "./LessonEditor.jsx";
import CopyDay from "./CopyDay.jsx";
import PeriodsEditor from "./PeriodsEditor.jsx";
import CoverPanel from "./CoverPanel.jsx";
import "./timetable.css";

const className = (c) => `${c.name}${c.section ? ` • ${c.section}` : ""}`;

function Summary({ week, by }) {
  const { filled, slots, withoutTeacher } = weekSummary(week);
  if (by === "teacher") {
    return <p className="muted">{filled === 1 ? "1 lesson a week" : `${filled} lessons a week`}</p>;
  }
  return (
    <p className="muted">
      {filled} of {slots} periods filled
      {withoutTeacher > 0 && <span className="week-card__missing"> · {withoutTeacher} without a teacher</span>}
    </p>
  );
}

/** One class's or teacher's week, with printing and (for a class, when allowed) editing. */
function WeekCard({ by, id, title, room, today, canWrite, onSetUp }) {
  const { school } = useAuth();
  const { data: week, error } = useWeek(by, id);
  const { data: curriculum = [] } = useCurriculum({ enabled: by === "classroom" && canWrite });
  const [editing, setEditing] = useState(null); // { weekday, period, lesson }
  const [copying, setCopying] = useState(false);

  if (error) return <div className="card empty-card">{error.message}</div>;
  if (!week) return <div className="card empty-card">Loading…</div>;
  if (!week.periods.some((p) => !p.is_break)) {
    return (
      <div className="card">
        <EmptyState
          icon="calendar"
          title="The school day isn't set up yet"
          action={
            canWrite && (
              <button type="button" className="btn primary" onClick={onSetUp}>
                Set up the periods
              </button>
            )
          }
        >
          {canWrite
            ? "Add the periods and breaks first; then fill in each class's lessons."
            : "The office adds the periods and lessons. They appear here when they are ready."}
        </EmptyState>
      </div>
    );
  }

  const editable = by === "classroom" && canWrite;
  const subjects = [
    ...new Set([
      ...curriculum.filter((c) => c.classroom_id === Number(id)).map((c) => c.subject),
      ...week.lessons.map((l) => l.subject),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const following = editing && nextPeriod(week.periods, editing.period.id);
  const pick = ({ weekday, period }) =>
    setEditing({
      weekday,
      period,
      lesson: week.lessons.find((l) => l.weekday === weekday && l.period_id === period.id) ?? null,
    });

  return (
    <div className="card week-card print-area">
      {/* A week is wider than it is tall. */}
      <style>{"@media print { @page { size: A4 landscape; margin: 10mm; } }"}</style>
      <div className="card__head">
        <div>
          <p className="print-only">{school?.name}</p>
          <h2>{title}</h2>
          <Summary week={week} by={by} />
        </div>
        <div className="week-card__actions no-print">
          {editable && week.lessons.length > 0 && week.days.length > 1 && (
            <button type="button" className="btn ghost small" onClick={() => setCopying(true)}>
              Copy a day
            </button>
          )}
          <button type="button" className="btn ghost small" onClick={() => window.print()}>
            Print
          </button>
        </div>
      </div>
      <WeekGrid week={week} by={by} today={today} onPick={editable ? pick : null} />
      {editing && (
        <LessonEditor
          key={`${editing.weekday}-${editing.period.id}`}
          room={room}
          weekday={editing.weekday}
          period={editing.period}
          lesson={editing.lesson}
          subjects={subjects}
          onNext={following ? () => pick({ weekday: editing.weekday, period: following }) : null}
          onClose={() => setEditing(null)}
        />
      )}
      {copying && <CopyDay room={room} week={week} onClose={() => setCopying(false)} />}
    </div>
  );
}

/** Who teaches what, where and when; and who takes over when a teacher is away. */
export default function TimetablePage() {
  const { can, user, school } = useAuth();
  const canWrite = can("classes:write");
  const seesTeachers = can("teachers:read");
  const [params, setParams] = useSearchParams();
  const { data: classrooms = [], isLoading } = useClassrooms();
  const { data: teachers = [] } = useTeachers({ enabled: seesTeachers });
  const { data: calendar } = useCalendar();
  const { data: periods } = usePeriods();

  const tabs = [
    user?.teacher_id && ["mine", "My week"],
    ["class", "Classes"],
    seesTeachers && ["teacher", "Teachers"],
    canWrite && seesTeachers && ["cover", "Cover"],
    canWrite && ["periods", "School day"],
  ].filter(Boolean);
  const view = tabs.some(([key]) => key === params.get("view")) ? params.get("view") : tabs[0][0];
  const show = (changes) => setParams((old) => ({ ...Object.fromEntries(old), view, ...changes }), { replace: true });

  const room = classrooms.find((c) => String(c.id) === params.get("class")) ?? classrooms[0];
  const teacher = teachers.find((t) => String(t.id) === params.get("teacher")) ?? teachers[0];
  const today = calendar && weekdayOf(calendar.today.day);
  const shared = { today, canWrite, onSetUp: () => show({ view: "periods" }) };

  return (
    <section className="section">
      <PageHeader
        icon="clock"
        tone="blue"
        title="Timetable"
        subtitle="Every class's week. A teacher can't be given two classes at the same time."
      />
      <div className="week-bar">
        {tabs.length > 1 && (
          <Segmented label="View" options={tabs} value={view} onChange={(key) => show({ view: key })} />
        )}
        {view === "class" && classrooms.length > 0 && (
          <select aria-label="Class" value={room.id} onChange={(e) => show({ class: e.target.value })}>
            {classrooms.map((c) => (
              <option key={c.id} value={c.id}>
                {className(c)}
              </option>
            ))}
          </select>
        )}
        {view === "teacher" && teachers.length > 0 && (
          <select aria-label="Teacher" value={teacher.id} onChange={(e) => show({ teacher: e.target.value })}>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {fullName(t)}
                {t.subject ? ` (${t.subject})` : ""}
              </option>
            ))}
          </select>
        )}
      </div>

      {view === "mine" && <WeekCard by="teacher" id={user.teacher_id} title="My week" {...shared} />}
      {view === "class" &&
        (room ? (
          <WeekCard key={room.id} by="classroom" id={room.id} title={className(room)} room={room} {...shared} />
        ) : (
          <div className="card">
            <EmptyState icon="classes" title={isLoading ? "Loading…" : "No classes yet"}>
              {!isLoading && "Add a class on the Classes page to give it a timetable."}
            </EmptyState>
          </div>
        ))}
      {view === "teacher" &&
        (teacher ? (
          <WeekCard key={teacher.id} by="teacher" id={teacher.id} title={fullName(teacher)} {...shared} />
        ) : (
          <div className="card">
            <EmptyState icon="teachers" title="No teachers yet">
              Add teachers on the Teachers page to see their weeks.
            </EmptyState>
          </div>
        ))}
      {view === "cover" && calendar && <CoverPanel today={calendar.today.day} schoolName={school?.name} />}
      {view === "periods" && periods && <PeriodsEditor periods={periods} />}
    </section>
  );
}
