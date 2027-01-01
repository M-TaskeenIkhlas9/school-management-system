import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import Icon from "../../app/Icon.jsx";
import { timetableApi, timetableKey } from "./api.js";
import { subjectTone } from "./week.js";
import "./timetable.css";

const clock = (timeZone) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }).format(new Date());

/** The school's time of day as "HH:MM", kept up to date. */
function useClock(timeZone) {
  const [time, setTime] = useState(() => clock(timeZone));
  useEffect(() => {
    const timer = setInterval(() => setTime(clock(timeZone)), 30_000);
    return () => clearInterval(timer);
  }, [timeZone]);
  return time;
}

/** A teacher's own lessons today, with the one going on now marked and any cover they give or get. */
export default function TodayLessons({ timeZone }) {
  const { data } = useQuery({ queryKey: [...timetableKey, "my-day"], queryFn: timetableApi.myDay });
  const now = useClock(timeZone);
  if (!data) return null;

  const lessons = data.lessons ?? [];
  return (
    <div className="card my-day">
      <div className="card__head">
        <div>
          <h2>Your lessons today</h2>
          {lessons.length > 0 && <p>{lessons.length === 1 ? "1 lesson" : `${lessons.length} lessons`}</p>}
        </div>
        <Link to="/timetable" className="link-arrow">
          My week <Icon name="arrow" size={16} />
        </Link>
      </div>
      {data.closed ? (
        <p className="muted">The school is closed today ({data.closed}).</p>
      ) : !lessons.length ? (
        <p className="muted">You have no lessons today.</p>
      ) : (
        <ol className="my-day__list">
          {lessons.map((l) => {
            const isNow = l.period.starts_at <= now && now < l.period.ends_at;
            const classes = [
              "lesson",
              `lesson--${subjectTone(l.subject)}`,
              isNow && "is-now",
              (l.period.ends_at <= now || l.covered_by) && "is-over",
            ];
            return (
              <li key={`${l.id}-${l.covering_for ?? ""}`} className={classes.filter(Boolean).join(" ")}>
                <span className="my-day__time">
                  {l.period.starts_at}–{l.period.ends_at}
                  {isNow && <b>Now</b>}
                </span>
                <strong>{l.class_name}</strong>
                <span>{l.subject}</span>
                {l.covering_for && <em>Cover for {l.covering_for}</em>}
                {l.covered_by && <em>{l.covered_by} takes this</em>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
