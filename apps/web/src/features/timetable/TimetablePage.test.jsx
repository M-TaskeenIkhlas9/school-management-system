import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { ToastProvider } from "../../components/Toast.jsx";

const auth = vi.hoisted(() => ({ current: null }));
vi.mock("../../auth/AuthContext.jsx", () => ({ useAuth: () => auth.current }));
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }));
vi.mock("../../api/client.js", () => ({ api: http }));

import TimetablePage from "./TimetablePage.jsx";

const PERIODS = [
  { id: 1, name: "Period 1", starts_at: "08:00", ends_at: "08:40", is_break: false },
  { id: 2, name: "Period 2", starts_at: "08:40", ends_at: "09:20", is_break: false },
];
const LESSON = { id: 5, weekday: 1, period_id: 1, subject: "Mathematics", teacher_id: 9, teacher_name: "Sara Ahmed" };

const answers = {
  "/classrooms": [{ id: 3, name: "Class 5", section: "A" }],
  "/teachers": [{ id: 9, first_name: "Sara", last_name: "Ahmed", subject: "Mathematics" }],
  "/curriculum": [{ classroom_id: 3, subject: "Urdu" }],
  "/calendar": { school_days: [1, 2], holidays: [], today: { day: "2027-01-04", open: true } },
  "/timetable/periods": PERIODS,
  "/timetable?classroom_id=3": { days: [1, 2], periods: PERIODS, lessons: [LESSON] },
  "/timetable?teacher_id=9": { days: [1, 2], periods: PERIODS, lessons: [{ ...LESSON, class_name: "Class 5" }] },
  "/timetable/free?weekday=1&period_id=2": [{ id: 4, name: "Nadia Malik", subject: "Urdu", lessons_that_day: 2 }],
};

const signIn = (permissions, user = { id: 1 }) => {
  auth.current = { user, school: { name: "Test School" }, can: (p) => permissions.includes(p) };
};
const show = (path = "/timetable") =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <TimetablePage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );

beforeEach(() => {
  for (const fn of Object.values(http)) fn.mockReset();
  http.get.mockImplementation((path) =>
    path in answers ? Promise.resolve(answers[path]) : Promise.reject(new Error(`Unexpected request: ${path}`))
  );
});

describe("TimetablePage", () => {
  it("lets the office fill an empty period with a teacher who is free", async () => {
    signIn(["classes:read", "classes:write", "teachers:read"]);
    http.put.mockResolvedValue({ id: 6 });
    show();

    fireEvent.click(await screen.findByRole("button", { name: "Add a lesson, Monday, Period 2" }));
    const form = await screen.findByRole("dialog", { name: "Add a lesson" });
    fireEvent.click(within(form).getByRole("button", { name: "Urdu" }));
    await within(form).findByRole("option", { name: /Nadia Malik \(Urdu\), 2 that day/ });
    fireEvent.change(within(form).getByRole("combobox", { name: /Teacher/ }), { target: { value: "4" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(http.put).toHaveBeenCalledWith("/timetable/lessons", {
        classroom_id: 3,
        weekday: 1,
        period_id: 2,
        subject: "Urdu",
        teacher_id: 4,
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows a teacher their own week first, with nothing to change", async () => {
    signIn(["classes:read"], { id: 2, teacher_id: 9 });
    show();
    expect(await screen.findByText("1 lesson a week")).toBeInTheDocument();
    expect(screen.getByText("Class 5")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add a lesson/ })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Cover" })).toBeNull();
    expect(http.get).not.toHaveBeenCalledWith("/teachers");
  });

  it("doesn't open an office-only view for someone who may not use it", async () => {
    signIn(["classes:read"]);
    show("/timetable?view=cover");
    expect(await screen.findByText("1 of 4 periods filled")).toBeInTheDocument();
    expect(screen.queryByText("Who is away?")).toBeNull();
  });
});
