-- Three reusable KST day slots. At most one observation and one compact forecast per day.
CREATE TABLE IF NOT EXISTS airport_weather_days (
  slot INTEGER PRIMARY KEY CHECK(slot BETWEEN 0 AND 2),
  day TEXT NOT NULL UNIQUE CHECK(length(day)=10),
  observation TEXT CHECK(length(observation)<=4096),
  forecast TEXT CHECK(length(forecast)<=4096),
  updated_at TEXT NOT NULL
);
