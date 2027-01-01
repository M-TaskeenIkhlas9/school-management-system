import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.js";

export const timetableKey = ["timetable"];

export const timetableApi = {
  week: (by, id) => api.get(`/timetable?${by}_id=${id}`),
  periods: () => api.get("/timetable/periods"),
  savePeriods: (periods, confirm) => api.put("/timetable/periods", { periods, confirm }),
  free: (weekday, periodId) => api.get(`/timetable/free?weekday=${weekday}&period_id=${periodId}`),
  setLesson: (lesson) => api.put("/timetable/lessons", lesson),
  removeLesson: (id) => api.del(`/timetable/lessons/${id}`),
  copyDay: (values) => api.post("/timetable/copy-day", values),
  myDay: () => api.get("/timetable/my-day"),
  coverPlan: (day, teacherId) => api.get(`/timetable/cover?day=${day}&teacher_id=${teacherId}`),
  coverOn: (day) => api.get(`/timetable/cover?day=${day}`),
  assignCover: (values) => api.post("/timetable/cover", values),
  removeCover: (id) => api.del(`/timetable/cover/${id}`),
};

/** One class's ("classroom") or teacher's ("teacher") week: { days, periods, lessons }. */
export const useWeek = (by, id) =>
  useQuery({
    queryKey: [...timetableKey, "week", by, Number(id)],
    queryFn: () => timetableApi.week(by, id),
    enabled: Boolean(id),
  });

export const usePeriods = () => useQuery({ queryKey: [...timetableKey, "periods"], queryFn: timetableApi.periods });
