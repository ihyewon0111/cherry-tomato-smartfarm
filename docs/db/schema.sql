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
