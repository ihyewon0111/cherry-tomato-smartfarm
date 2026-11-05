"""데이터 저장 계층 (FR-07 이력 저장, FR-08 경보 기록).

SQLite로 구현하여 별도 서버 없이 실행되며, 실제 구축 시에는 같은 스키마를
PostgreSQL(+TimescaleDB) 등으로 옮길 수 있도록 표준 SQL만 사용한다.

테이블 구성 (마스터 6 + 이력 7)
  마스터 : farm, zone, crop_batch, stage_target, sensor, actuator
  이력   : sensor_reading, control_log, alert, pollination_log, fruit,
           harvest_log, daily_summary
"""
import sqlite3
from datetime import datetime, timedelta

SCHEMA = """
PRAGMA foreign_keys = ON;

-- ───────── 마스터 테이블 ─────────
CREATE TABLE IF NOT EXISTS farm (
    farm_id      INTEGER PRIMARY KEY,
    name         TEXT    NOT NULL,
    location     TEXT,
    area_m2      REAL
);

CREATE TABLE IF NOT EXISTS zone (               -- 온실 내 재배 구역(베드)
    zone_id      INTEGER PRIMARY KEY,
    farm_id      INTEGER NOT NULL REFERENCES farm(farm_id),
    name         TEXT    NOT NULL,
    area_m2      REAL
);

CREATE TABLE IF NOT EXISTS stage_target (       -- 생육 단계별 목표값 (config.py와 동일)
    stage_id     INTEGER PRIMARY KEY,
    name         TEXT    NOT NULL UNIQUE,
    start_day    INTEGER NOT NULL,
    day_temp_min REAL, day_temp_max REAL,
    night_temp_min REAL, night_temp_max REAL,
    hum_min REAL, hum_max REAL,
    ec_min  REAL, ec_max  REAL,
    ph_min  REAL, ph_max  REAL,
    dli_target   REAL,
    photoperiod  INTEGER
);

CREATE TABLE IF NOT EXISTS crop_batch (         -- 작기(한 번 파종~수확 주기)
    batch_id     INTEGER PRIMARY KEY,
    zone_id      INTEGER NOT NULL REFERENCES zone(zone_id),
    variety      TEXT    NOT NULL,              -- 품종 (예: 방울토마토 '미니찰')
    sow_date     TEXT    NOT NULL,              -- 파종일 (YYYY-MM-DD)
    tray_cells   INTEGER,
    germination_rate REAL,
    current_stage_id INTEGER REFERENCES stage_target(stage_id)
);

CREATE TABLE IF NOT EXISTS sensor (
    sensor_id    INTEGER PRIMARY KEY,
    zone_id      INTEGER NOT NULL REFERENCES zone(zone_id),
    kind         TEXT    NOT NULL,              -- temp/humidity/co2/par/ec/ph
    unit         TEXT,
    valid_min    REAL,
    valid_max    REAL
);

CREATE TABLE IF NOT EXISTS actuator (
    actuator_id  INTEGER PRIMARY KEY,
    zone_id      INTEGER NOT NULL REFERENCES zone(zone_id),
    kind         TEXT    NOT NULL               -- heater/cooler/vent/led/co2/...
);

-- ───────── 이력(트랜잭션) 테이블 ─────────
CREATE TABLE IF NOT EXISTS sensor_reading (
    reading_id   INTEGER PRIMARY KEY,
    sensor_id    INTEGER NOT NULL REFERENCES sensor(sensor_id),
    ts           TEXT    NOT NULL,
    value        REAL    NOT NULL,
    is_valid     INTEGER NOT NULL DEFAULT 1     -- NFR-02 범위 검사 결과
);
CREATE INDEX IF NOT EXISTS ix_reading_sensor_ts ON sensor_reading(sensor_id, ts);

CREATE TABLE IF NOT EXISTS control_log (        -- 구동기 상태가 '바뀐' 시점만 기록
    log_id       INTEGER PRIMARY KEY,
    actuator_id  INTEGER NOT NULL REFERENCES actuator(actuator_id),
    ts           TEXT    NOT NULL,
    state        INTEGER NOT NULL,              -- 1=ON, 0=OFF
    reason       TEXT
);
CREATE INDEX IF NOT EXISTS ix_control_act_ts ON control_log(actuator_id, ts);

CREATE TABLE IF NOT EXISTS alert (
    alert_id     INTEGER PRIMARY KEY,
    zone_id      INTEGER NOT NULL REFERENCES zone(zone_id),
    ts           TEXT    NOT NULL,
    level        TEXT    NOT NULL,              -- INFO/WARN/CRITICAL
    message      TEXT    NOT NULL,
    acknowledged INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pollination_log (
    batch_id     INTEGER NOT NULL REFERENCES crop_batch(batch_id),
    date         TEXT    NOT NULL,
    new_flowers  INTEGER,
    bee_visits   REAL,
    vibration    INTEGER,                       -- 진동수분기 가동 여부
    pollinated   INTEGER,
    PRIMARY KEY (batch_id, date)
);

CREATE TABLE IF NOT EXISTS fruit (
    fruit_id     TEXT    PRIMARY KEY,
    batch_id     INTEGER NOT NULL REFERENCES crop_batch(batch_id),
    truss_no     INTEGER,                       -- 화방 번호
    set_date     TEXT,                          -- 착과일
    red_ratio    REAL,
    ripeness     TEXT,
    harvested_at TEXT
);

CREATE TABLE IF NOT EXISTS harvest_log (
    harvest_id   INTEGER PRIMARY KEY,
    batch_id     INTEGER NOT NULL REFERENCES crop_batch(batch_id),
    date         TEXT    NOT NULL,
    fruit_count  INTEGER NOT NULL,
    est_weight_g REAL
);

CREATE TABLE IF NOT EXISTS daily_summary (
    batch_id     INTEGER NOT NULL REFERENCES crop_batch(batch_id),
    date         TEXT    NOT NULL,
    stage_id     INTEGER REFERENCES stage_target(stage_id),
    avg_temp     REAL,
    temp_in_range_pct REAL,
    dli          REAL,
    led_hours    REAL,
    ec           REAL,
    ph           REAL,
    PRIMARY KEY (batch_id, date)
);
"""

SENSOR_UNITS = {"temp": "℃", "humidity": "%", "co2": "ppm",
                "par": "µmol/m²/s", "ec": "dS/m", "ph": "pH"}
ACTUATORS = ["heater", "cooler", "vent", "dehumidifier", "fogger", "co2",
             "dose_a_b", "dilute", "dose_acid", "dose_base", "irrigation", "led"]
CHERRY_TOMATO_G = 15.0   # 방울토마토 1과 평균 중량(추정)


class FarmDB:
    def __init__(self, path: str = ":memory:", start_date: str = "2026-07-08"):
        self.con = sqlite3.connect(path)
        self.con.executescript(SCHEMA)
        self.start = datetime.fromisoformat(start_date)
        self._last_state = {}
        self._reading_buf = []
        self.sensor_ids, self.actuator_ids, self.stage_ids = {}, {}, {}

    # ---------- 시간 변환 ----------
    def ts(self, day: int, minute_of_day: int = 0) -> str:
        return (self.start + timedelta(days=day, minutes=minute_of_day)).strftime("%Y-%m-%d %H:%M")

    def date(self, day: int) -> str:
        return (self.start + timedelta(days=day)).strftime("%Y-%m-%d")

    # ---------- 마스터 데이터 ----------
    def init_master(self, stages, valid_range, variety="방울토마토(미니찰)", tray_cells=128) -> int:
        c = self.con
        c.execute("INSERT INTO farm VALUES (1, '스마트팜 실습온실', '경기도', 330)")
        c.execute("INSERT INTO zone VALUES (1, 1, 'A동 1베드', 60)")
        for i, (start_day, t) in enumerate(stages, start=1):
            c.execute("INSERT INTO stage_target VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                      (i, t.name, start_day, *t.day_temp, *t.night_temp, *t.humidity,
                       *t.ec, *t.ph, t.dli_target, t.photoperiod))
            self.stage_ids[t.name] = i
        for i, (kind, (lo, hi)) in enumerate(valid_range.items(), start=1):
            c.execute("INSERT INTO sensor VALUES (?,?,?,?,?,?)", (i, 1, kind, SENSOR_UNITS[kind], lo, hi))
            self.sensor_ids[kind] = i
        for i, kind in enumerate(ACTUATORS, start=1):
            c.execute("INSERT INTO actuator VALUES (?,?,?)", (i, 1, kind))
            self.actuator_ids[kind] = i
        cur = c.execute("INSERT INTO crop_batch (zone_id, variety, sow_date, tray_cells, current_stage_id)"
                        " VALUES (1, ?, ?, ?, 1)", (variety, self.date(0), tray_cells))
        self.batch_id = cur.lastrowid
        c.commit()
        return self.batch_id

    # ---------- 이력 기록 ----------
    def log_readings(self, day, minute, reading, valid_fn):
        t = self.ts(day, minute)
        for kind, sid in self.sensor_ids.items():
            v = getattr(reading, kind)
            self._reading_buf.append((sid, t, v, 1 if valid_fn(kind, v) else 0))
        if len(self._reading_buf) >= 5000:
            self.flush()

    def log_actions(self, day, minute, actions: dict, reason: str = ""):
        """상태 변화(ON↔OFF)가 있을 때만 control_log에 기록한다."""
        t = self.ts(day, minute)
        for kind, state in actions.items():
            if kind not in self.actuator_ids:
                continue
            state = 1 if state else 0
            if self._last_state.get(kind) != state:
                self.con.execute("INSERT INTO control_log (actuator_id, ts, state, reason) VALUES (?,?,?,?)",
                                 (self.actuator_ids[kind], t, state, reason))
                self._last_state[kind] = state

    def log_alert(self, day, minute, message, level="WARN"):
        self.con.execute("INSERT INTO alert (zone_id, ts, level, message) VALUES (1,?,?,?)",
                         (self.ts(day, int(minute)), level, message))

    def log_pollination(self, day, new_flowers, visits, vibration, pollinated):
        self.con.execute("INSERT INTO pollination_log VALUES (?,?,?,?,?,?)",
                         (self.batch_id, self.date(day), new_flowers, round(visits, 2),
                          int(vibration), pollinated))

    def log_harvest(self, day, fruits, set_days):
        for f, set_day in zip(fruits, set_days):
            from smartfarm.harvest import red_ratio
            self.con.execute("INSERT INTO fruit VALUES (?,?,?,?,?,?,?)",
                             (f"{self.batch_id}-{f.fruit_id}-{day}", self.batch_id, f.truss,
                              self.date(set_day), round(red_ratio(f.pixels), 2), f.stage, self.date(day)))
        if fruits:
            self.con.execute("INSERT INTO harvest_log (batch_id, date, fruit_count, est_weight_g)"
                             " VALUES (?,?,?,?)",
                             (self.batch_id, self.date(day), len(fruits), len(fruits) * CHERRY_TOMATO_G))

    def log_daily(self, day, row):
        self.con.execute("INSERT INTO daily_summary VALUES (?,?,?,?,?,?,?,?,?)",
                         (self.batch_id, self.date(day), self.stage_ids.get(row["stage"]),
                          row["avg_temp"], row["temp_in_range_pct"], row["dli"], row["led_hours"],
                          row["ec"], row["ph"]))
        self.con.execute("UPDATE crop_batch SET current_stage_id=? WHERE batch_id=?",
                         (self.stage_ids.get(row["stage"]), self.batch_id))

    def set_germination(self, rate):
        self.con.execute("UPDATE crop_batch SET germination_rate=? WHERE batch_id=?",
                         (round(rate, 3), self.batch_id))

    def flush(self):
        if self._reading_buf:
            self.con.executemany("INSERT INTO sensor_reading (sensor_id, ts, value, is_valid)"
                                 " VALUES (?,?,?,?)", self._reading_buf)
            self._reading_buf.clear()
        self.con.commit()

    def close(self):
        self.flush()
        self.con.close()

    def table_counts(self) -> dict:
        names = [r[0] for r in self.con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' ORDER BY rowid")]
        return {n: self.con.execute(f"SELECT COUNT(*) FROM {n}").fetchone()[0] for n in names}
