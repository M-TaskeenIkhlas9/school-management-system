-- A fourth attendance mark: approved leave (the family told the school). It is not an absence, so
-- parents get no alert for it, and it counts neither for nor against the attendance rate.
ALTER TABLE attendance MODIFY status ENUM('present','absent','late','leave') DEFAULT 'present';
