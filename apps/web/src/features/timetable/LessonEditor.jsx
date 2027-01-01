import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useApiMutation } from "../../api/queries.js";
import Drawer from "../../components/Drawer.jsx";
import { WEEKDAYS } from "../calendar/dates.js";
import { timetableApi, timetableKey } from "./api.js";
import { rankTeachers } from "./week.js";

/** What one class does in one period: the subject and, from the teachers who are free then, who takes it. */
export default function LessonEditor({ room, weekday, period, lesson, subjects, onNext, onClose }) {
  const [subject, setSubject] = useState(lesson?.subject ?? "");
  const [teacherId, setTeacherId] = useState(lesson?.teacher_id ? String(lesson.teacher_id) : "");
  const { data: free, isLoading } = useQuery({
    queryKey: [...timetableKey, "free", weekday, period.id],
    queryFn: () => timetableApi.free(weekday, period.id),
  });
  const save = useApiMutation(timetableApi.setLesson, { invalidate: [timetableKey], success: "Lesson saved" });
  const remove = useApiMutation(timetableApi.removeLesson, { invalidate: [timetableKey], success: "Lesson removed" });

  const ranked = rankTeachers(free ?? [], subject);
  const suggested = ranked.filter((t) => t.teaches_it);
  const others = ranked.filter((t) => !t.teaches_it);
  const option = (t) => (
    <option key={t.id} value={t.id}>
      {t.name}
      {t.subject ? ` (${t.subject})` : ""}
      {t.lessons_that_day ? `, ${t.lessons_that_day} that day` : ", free all day"}
    </option>
  );

  const submit = (e) => {
    e.preventDefault();
    const goOn = e.nativeEvent.submitter?.value === "next";
    save.mutate(
      {
        classroom_id: room.id,
        weekday,
        period_id: period.id,
        subject: subject.trim(),
        teacher_id: teacherId ? Number(teacherId) : null,
      },
      { onSuccess: () => (goOn ? onNext() : onClose()) }
    );
  };

  return (
    <Drawer title={lesson ? "Change lesson" : "Add a lesson"} onClose={onClose}>
      <form className="lesson-form" onSubmit={submit}>
        <div>
          <h2>{room.name}</h2>
          <p className="muted">
            {WEEKDAYS[weekday]}, {period.name} ({period.starts_at}–{period.ends_at})
          </p>
        </div>
        <label className="field-label">
          Subject
          <input
            required
            autoFocus
            maxLength={100}
            list="timetable-subjects"
            placeholder="Mathematics"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
          <datalist id="timetable-subjects">
            {subjects.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        {subjects.length > 0 && (
          <div className="subject-picks" aria-label="Subjects of this class">
            {subjects.map((s) => (
              <button
                key={s}
                type="button"
                className={s === subject ? "is-active" : ""}
                aria-pressed={s === subject}
                onClick={() => setSubject(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <label className="field-label">
          Teacher
          <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
            <option value="">{isLoading ? "Loading…" : "Not decided yet"}</option>
            {lesson?.teacher_id && (
              <option value={lesson.teacher_id}>{lesson.teacher_name} (teaches this lesson now)</option>
            )}
            {suggested.length > 0 && <optgroup label={`Teach ${subject}`}>{suggested.map(option)}</optgroup>}
            {others.length > 0 && (
              <optgroup label={suggested.length ? "Other free teachers" : "Free then"}>{others.map(option)}</optgroup>
            )}
          </select>
          <span className="label-hint">
            {free && !free.length && !lesson?.teacher_id
              ? "Every teacher has a lesson in this period."
              : "Only teachers who are free in this period are listed."}
          </span>
        </label>
        <div className="form-actions">
          <button type="submit" value="close" className="btn primary" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
          {onNext && (
            <button type="submit" value="next" className="btn ghost" disabled={save.isPending}>
              Save, next period
            </button>
          )}
          {lesson && (
            <button
              type="button"
              className="btn link danger-text lesson-form__remove"
              disabled={remove.isPending}
              onClick={() => remove.mutate(lesson.id, { onSuccess: onClose })}
            >
              Remove lesson
            </button>
          )}
        </div>
      </form>
    </Drawer>
  );
}
