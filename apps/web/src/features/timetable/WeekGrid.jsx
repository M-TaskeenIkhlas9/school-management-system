import { useState } from "react";
import Icon from "../../app/Icon.jsx";
import { WEEKDAYS } from "../calendar/dates.js";
import { lessonAt, subjectTone } from "./week.js";

function Lesson({ lesson, by }) {
  const [main, detail] =
    by === "teacher" ? [lesson.class_name, lesson.subject] : [lesson.subject, lesson.teacher_name ?? "No teacher yet"];
  return (
    <>
      <strong>{main}</strong>
      <span className={by === "classroom" && !lesson.teacher_id ? "lesson__missing" : ""}>{detail}</span>
    </>
  );
}

/**
 * A week as a table: periods down the side, days across. On a phone it shows one day at a time.
 * With `onPick`, every teaching period is a button (an empty one shows a plus).
 */
export default function WeekGrid({ week, by, today, onPick }) {
  const [chosen, setChosen] = useState(null);
  const day = week.days.includes(chosen) ? chosen : week.days.includes(today) ? today : week.days[0];
  const shown = (d) => (d === day ? "is-shown" : "");

  return (
    <>
      <div className="week-days" role="tablist" aria-label="Day">
        {week.days.map((d) => (
          <button
            key={d}
            type="button"
            role="tab"
            aria-selected={d === day}
            className={d === day ? "is-active" : ""}
            onClick={() => setChosen(d)}
          >
            {WEEKDAYS[d].slice(0, 3)}
          </button>
        ))}
      </div>
      <div className="week-scroll">
        <table className="week">
          <thead>
            <tr>
              <th scope="col" className="week__corner">
                <span className="sr-only">Period</span>
              </th>
              {week.days.map((d) => (
                <th key={d} scope="col" className={`${shown(d)} ${d === today ? "is-today" : ""}`}>
                  {WEEKDAYS[d]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {week.periods.map((p) => (
              <tr key={p.id} className={p.is_break ? "week__break" : ""}>
                <th scope="row">
                  <strong>{p.name}</strong>
                  <span>
                    {p.starts_at}–{p.ends_at}
                  </span>
                </th>
                {week.days.map((d) => {
                  if (p.is_break) return <td key={d} className={shown(d)} aria-label="Break" />;
                  const lesson = lessonAt(week.lessons, d, p.id);
                  const tone = lesson ? `lesson--${subjectTone(lesson.subject)}` : "lesson--empty";
                  const content = lesson ? (
                    <Lesson lesson={lesson} by={by} />
                  ) : (
                    onPick && <Icon name="plus" size={16} />
                  );
                  const where = `${WEEKDAYS[d]}, ${p.name}`;
                  return (
                    <td key={d} className={shown(d)}>
                      {onPick ? (
                        <button
                          type="button"
                          className={`lesson ${tone}`}
                          aria-label={lesson ? `Change ${lesson.subject}, ${where}` : `Add a lesson, ${where}`}
                          onClick={() => onPick({ weekday: d, period: p, lesson })}
                        >
                          {content}
                        </button>
                      ) : (
                        <div className={`lesson ${tone}`}>{content || <span className="sr-only">Free</span>}</div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
