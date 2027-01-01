/**
 * How attendance rates are counted, in one place: late counts as present, and a day on approved
 * leave counts neither for nor against the student.
 *   AVG(attended("a.status"))     1, 0 or NULL per mark (AVG skips NULLs; NULL if nothing counts)
 *   SUM(countable("a.status"))    marks that count
 */
export const attended = (column = "status") =>
  `CASE WHEN ${column} IN ('present','late') THEN 1 WHEN ${column} = 'absent' THEN 0 END`;

export const countable = (column = "status") => `CASE WHEN ${column} = 'leave' THEN 0 ELSE 1 END`;
