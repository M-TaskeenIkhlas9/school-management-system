-- The school calendar: which weekdays the school is open (set on the Calendar page, otherwise
-- SCHOOL_DAYS) and the holidays when it is closed.
ALTER TABLE school_settings ADD COLUMN school_days VARCHAR(20) NULL AFTER raast_id; -- "1,2,3,4,5", 0 = Sunday

CREATE TABLE IF NOT EXISTS school_holidays (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,            -- the last day closed (same as starts_on for one day)
  created_by INT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_holiday_dates CHECK (ends_on >= starts_on),
  INDEX idx_holidays_dates (starts_on, ends_on),
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
