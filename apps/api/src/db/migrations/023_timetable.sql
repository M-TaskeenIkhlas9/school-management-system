-- Timetable. The periods of the school day are shared by all classes; a lesson is one class's subject
-- and teacher in one period of one weekday. The unique keys make a double booking impossible, even
-- when two people edit at once.
CREATE TABLE IF NOT EXISTS timetable_periods (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  is_break TINYINT(1) NOT NULL DEFAULT 0,
  CONSTRAINT chk_period_times CHECK (ends_at > starts_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS timetable_lessons (
  id INT AUTO_INCREMENT PRIMARY KEY,
  classroom_id INT NOT NULL,
  weekday TINYINT NOT NULL,         -- 0 = Sunday … 6 = Saturday
  period_id INT NOT NULL,
  subject VARCHAR(100) NOT NULL,
  teacher_id INT NULL,              -- NULL: no teacher yet
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_lesson_class (classroom_id, weekday, period_id),
  UNIQUE KEY uq_lesson_teacher (teacher_id, weekday, period_id),
  FOREIGN KEY (classroom_id) REFERENCES classrooms(id) ON DELETE CASCADE,
  FOREIGN KEY (period_id) REFERENCES timetable_periods(id) ON DELETE CASCADE,
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Cover: who takes an absent teacher's lesson on one date.
CREATE TABLE IF NOT EXISTS timetable_cover (
  id INT AUTO_INCREMENT PRIMARY KEY,
  day DATE NOT NULL,
  lesson_id INT NOT NULL,
  period_id INT NOT NULL,           -- the lesson's period, kept here for the unique key
  teacher_id INT NOT NULL,          -- who covers
  created_by INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cover_lesson (day, lesson_id),
  UNIQUE KEY uq_cover_teacher (day, period_id, teacher_id),
  FOREIGN KEY (lesson_id) REFERENCES timetable_lessons(id) ON DELETE CASCADE,
  FOREIGN KEY (period_id) REFERENCES timetable_periods(id) ON DELETE CASCADE,
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
