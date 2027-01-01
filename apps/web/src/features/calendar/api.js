import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.js";

export const calendarKey = ["calendar"];

export const calendarApi = {
  get: () => api.get("/calendar"),
  setSchoolDays: (school_days) => api.put("/calendar/school-days", { school_days }),
  save: ({ id, ...holiday }) =>
    id ? api.put(`/calendar/holidays/${id}`, holiday) : api.post("/calendar/holidays", holiday),
  remove: (id) => api.del(`/calendar/holidays/${id}`),
  addNational: (year) => api.post("/calendar/holidays/national", { year }),
};

/** School days, every holiday, and whether the school is open today. */
export const useCalendar = (options = {}) => useQuery({ queryKey: calendarKey, queryFn: calendarApi.get, ...options });
