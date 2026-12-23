"""실제 온실 제어 서비스 (v3.0).

라즈베리파이에서 systemd 서비스로 24시간 돈다.
    python -m smartfarm.service --config config/farm.toml            # 실제 장비
    python -m smartfarm.service --config config/farm.toml --dry-run  # 장비 없이 가짜 장치로 시연

10분마다(벽시계 :00, :10, :20 …) 한 번:
    센서 읽기 → 고장 확인 → 생육 단계 목표(DB) → 판단(controllers) → 안전장치(safety) → 릴레이 → DB 기록
하루 작업: 12시 꽃가루받이 점검(개화 후), 9시 열매 촬영·수확 지시(수확기), 자정 하루 요약.
"""
import argparse
import logging
import math
import os
import signal
import socket
import threading
import time
import tomllib
from datetime import date, datetime, timedelta

from smartfarm.config import CONTROL_INTERVAL_MIN, DAY_END_HOUR, DAY_START_HOUR, STAGES, StageTarget
from smartfarm.controllers import ClimateController, LightController, NutrientController, PollinationManager
from smartfarm.db import FarmDB
from smartfarm.harvest import plan_harvest, red_ratio
from smartfarm.safety import SafetyGuard
from smartfarm.sensors import VALID_RANGE, is_valid

log = logging.getLogger("smartfarm")
SENSORS = ("temp", "humidity", "co2", "par", "ec", "ph")
ALERT_GRACE_MIN = 30          # 낮↔밤 목표가 바뀐 직후 이 시간 동안은 고온 경보를 미룬다 (이슈 #5)
FRUIT_WEIGHT_G = 15.0


# ---------------------------------------------------------------- 시계
class RealClock:
    def now(self) -> datetime:
        return datetime.now().replace(second=0, microsecond=0)

    def sleep_until(self, t: datetime, stop: threading.Event):
        stop.wait(max(0.0, (t - datetime.now()).total_seconds()))


class SimClock:
    """시험·시연용: 기다리지 않고 시각만 앞으로 돌린다."""

    def __init__(self, start: datetime, speed: float = 0):
        self.t, self.speed = start, speed

    def now(self) -> datetime:
        return self.t

    def sleep_until(self, t: datetime, stop: threading.Event):
        if self.speed:
            stop.wait(self.speed)
        self.t = t


def in_switch_grace(minute_of_day: int) -> bool:
    """낮↔밤 목표가 바뀐 뒤 ALERT_GRACE_MIN분 안이면 True (그동안 고온 경보를 미룸, 이슈 #5)."""
    since = min((minute_of_day - DAY_START_HOUR * 60) % 1440, (minute_of_day - DAY_END_HOUR * 60) % 1440)
    return since < ALERT_GRACE_MIN


def next_boundary(now: datetime, interval: int) -> datetime:
    base = now.replace(second=0, microsecond=0)
    return base + timedelta(minutes=interval - base.minute % interval)


# ---------------------------------------------------------------- 펄스 장치
class TimerPulser:
    """펌프·밸브를 N초만 켰다가 끈다 (실제 장비: 타이머 스레드)."""

    def __init__(self, relays):
        self.relays, self.timers = relays, {}

    def start(self, name, seconds):
        self.cancel(name)
        self.relays.set(name, True)
        t = threading.Timer(seconds, self.relays.set, args=(name, False))
        t.daemon = True
        self.timers[name] = t
        t.start()

    def cancel(self, name=None):
        for n in ([name] if name else list(self.timers)):
            t = self.timers.pop(n, None)
            if t:
                t.cancel()
                self.relays.set(n, False)


class InstantPulser:
    """시험·시연용: 켰다는 기록만 남기고 바로 끈다."""

    def __init__(self, relays):
        self.relays, self.done = relays, []

    def start(self, name, seconds):
        self.relays.set(name, True)
        self.done.append((name, seconds))
        self.relays.set(name, False)

    def cancel(self, name=None):
        pass


# ---------------------------------------------------------------- DB 연결
def attach_db(path: str, sow_date: date, variety: str, relay_names) -> FarmDB:
    """DB가 없으면 만들고, 있으면 같은 작기를 이어서 쓴다 (재시작해도 기록이 지워지지 않음)."""
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    db = FarmDB(path, start_date=sow_date.isoformat())
    c = db.con
    if c.execute("SELECT COUNT(*) FROM farm").fetchone()[0] == 0:
        db.init_master(STAGES, VALID_RANGE, variety=variety)
    else:
        db.sensor_ids = {k: i for i, k in c.execute("SELECT sensor_id, kind FROM sensor")}
        db.actuator_ids = {k: i for i, k in c.execute("SELECT actuator_id, kind FROM actuator")}
        db.stage_ids = {n: i for i, n in c.execute("SELECT stage_id, name FROM stage_target")}
        row = c.execute("SELECT batch_id FROM crop_batch WHERE sow_date = ? ORDER BY batch_id DESC LIMIT 1",
                        (sow_date.isoformat(),)).fetchone()
        if row:
            db.batch_id = row[0]
        else:                                     # 새 작기 시작
            db.batch_id = c.execute("INSERT INTO crop_batch (zone_id, variety, sow_date, current_stage_id) "
                                    "VALUES (1, ?, ?, 1)", (variety, sow_date.isoformat())).lastrowid
    for n in relay_names:                         # 설정에 새로 생긴 장치(예: 진동수분기)를 표에 추가
        if n not in db.actuator_ids:
            db.actuator_ids[n] = c.execute("INSERT INTO actuator (zone_id, kind) VALUES (1, ?)", (n,)).lastrowid
    c.commit()
    return db


def load_stages(db: FarmDB) -> list:
    """생육 단계 목표값을 DB에서 읽는다 (관리자 사이트에서 고친 값이 다음 주기에 반영됨)."""
    rows = db.con.execute(
        "SELECT start_day, name, day_temp_min, day_temp_max, night_temp_min, night_temp_max, hum_min, hum_max,"
        " ec_min, ec_max, ph_min, ph_max, dli_target, photoperiod FROM stage_target ORDER BY start_day").fetchall()
    return [(r[0], StageTarget(r[1], (r[2], r[3]), (r[4], r[5]), (r[6], r[7]), (r[8], r[9]),
                               (r[10], r[11]), r[12], r[13])) for r in rows]


def sd_notify(msg: str):
    """systemd 감시(watchdog)에 '살아 있음'을 알린다. systemd 밖에서는 아무 일도 안 함."""
    addr = os.environ.get("NOTIFY_SOCKET")
    if not addr:
        return
    if addr.startswith("@"):
        addr = "\0" + addr[1:]
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
        s.connect(addr)
        s.sendall(msg.encode())


# ---------------------------------------------------------------- 서비스
class FarmService:
    def __init__(self, cfg: dict, sensors, relays, camera, hive, db: FarmDB, clock, guard: SafetyGuard, pulser):
        self.cfg, self.sensors, self.relays, self.camera, self.hive = cfg, sensors, relays, camera, hive
        self.db, self.clock, self.guard, self.pulser = db, clock, guard, pulser
        farm = cfg["farm"]
        self.sow = date.fromisoformat(farm["sow_date"])
        self.interval = farm.get("control_interval_min", CONTROL_INTERVAL_MIN)
        self.estop_file = farm.get("estop_file")
        self.heartbeat_file = farm.get("heartbeat_file")
        p = cfg.get("pollination", {})
        self.flowering_day, self.pollination_hour = p.get("flowering_day", 50), p.get("check_hour", 12)
        self.new_flowers_per_day = p.get("new_flowers_per_day", 20)
        h = cfg.get("harvest", {})
        self.harvest_day, self.scan_hour = h.get("start_day", 70), h.get("scan_hour", 9)

        self.climate, self.light = ClimateController(), LightController()
        self.nutrient, self.polli = NutrientController(), PollinationManager()
        self.faults = set()
        self.stop = threading.Event()
        self.today = None
        self._reset_day_stats()

    # ---- 하루 통계
    def _reset_day_stats(self):
        self.samples, self.in_range, self.led_minutes = 0, 0, 0
        self.temps, self.day_temps, self.day_pars = [], [], []
        self.last_ec = self.last_ph = None
        self.done_jobs = set()

    def day_no(self, now) -> int:
        return (now.date() - self.sow).days

    def stage(self, day: int) -> StageTarget:
        current = None
        for start, target in load_stages(self.db):
            if current is None or day >= start:
                current = target
        return current

    def _alert(self, now, msg, level="WARN"):
        log.warning("[%s] %s", level, msg)
        self.db.log_alert(self.day_no(now), now.hour * 60 + now.minute, msg, level)

    # ---- 10분 한 번
    def tick(self):
        now = self.clock.now()
        if self.today is None:
            self.today = now.date()
        elif now.date() != self.today:
            self.finish_day(self.today)
            self.today = now.date()

        day, minute, hour = self.day_no(now), now.hour * 60 + now.minute, now.hour + now.minute / 60
        stage = self.stage(day)
        r = self.sensors.read()
        # 측정값 기록: 범위 밖 값은 '이상'으로 남기고, 응답이 없어 값이 없는 센서(NaN)는 건너뛴다.
        # (NaN을 그대로 넣으면 NOT NULL 제약에 걸려 주기 전체가 실패한다 — 시험에서 발견)
        ts = self.db.ts(day, minute)
        for kind, sid in self.db.sensor_ids.items():
            v = getattr(r, kind)
            if not math.isnan(v):
                self.db._reading_buf.append((sid, ts, v, 1 if is_valid(kind, v) else 0))

        # 센서 고장: 새로 생기면 '심각', 회복되면 '안내'
        faults = {k for k in SENSORS if math.isnan(getattr(r, k)) or not is_valid(k, getattr(r, k))}
        for k in faults - self.faults:
            self._alert(now, f"{k} 센서 이상 (값 {getattr(r, k)})", "CRITICAL")
        for k in self.faults - faults:
            self._alert(now, f"{k} 센서 회복", "INFO")
        self.faults = faults

        # 판단 (시뮬레이션과 똑같은 controllers)
        req = self.climate.decide(r.temp, r.humidity, r.co2, hour, stage)
        req.update(self.nutrient.decide(r.ec, r.ph, stage))
        req["irrigation"] = self.nutrient.irrigate_now(now.hour, now.minute)
        if "par" in faults:
            req["led"] = False                  # 빛 센서가 고장이면 하루 빛 총량 계산을 멈춘다
        else:
            req["led"] = self.light.decide(r.par, hour, stage.dli_target, stage.photoperiod, self.interval)

        # 안전장치 → 릴레이
        estop = bool(self.estop_file and os.path.exists(self.estop_file))
        d = self.guard.filter(now, req, self.relays.states(), self.faults, estop)
        if estop:
            self.pulser.cancel()
        self.relays.apply(d.states)
        for name, sec in d.pulses.items():
            self.pulser.start(name, sec)
        for msg in d.alerts:
            self._alert(now, msg, "WARN")
        logged = {**d.states, **{n: n in d.pulses for n in self.guard.pulse_seconds}}
        reason = stage.name + ("; " + "; ".join(d.notes) if d.notes else "")
        self.db.log_actions(day, minute, logged, reason=reason[:200])

        # 하루 통계와 고온 경보
        if "temp" not in faults:
            is_day = DAY_START_HOUR <= hour < DAY_END_HOUR
            lo, hi = stage.day_temp if is_day else stage.night_temp
            self.samples += 1
            self.temps.append(r.temp)
            self.in_range += lo - 1 <= r.temp <= hi + 1
            if r.temp > hi + 5 and not in_switch_grace(minute):
                self._alert(now, f"고온 {r.temp}℃ (목표 최고 {hi}℃)")
            if is_day:
                self.day_temps.append(r.temp)
        if "par" not in faults and DAY_START_HOUR <= hour < DAY_END_HOUR:
            self.day_pars.append(r.par)
        self.led_minutes += self.interval if d.states.get("led") else 0
        if "ec" not in faults:
            self.last_ec = r.ec
        if "ph" not in faults:
            self.last_ph = r.ph

        self.daily_jobs(now, day)
        self.db.flush()
        self.heartbeat(now)
        return {"time": now, "reading": r, "decision": d, "stage": stage.name}

    # ---- 하루 작업
    def daily_jobs(self, now, day):
        if now.hour == self.pollination_hour and day >= self.flowering_day and "polli" not in self.done_jobs:
            self.done_jobs.add("polli")
            visits = self.hive.visits_per_flower(self.polli.open_flowers + self.new_flowers_per_day)
            avg_t = sum(self.day_temps) / len(self.day_temps) if self.day_temps else 0
            avg_p = sum(self.day_pars) / len(self.day_pars) if self.day_pars else 0
            p = self.polli.daily_update(self.new_flowers_per_day, visits, avg_t, avg_p)
            self.db.log_pollination(day, self.new_flowers_per_day, visits, p["vibration"], p["pollinated_today"])
            if p["vibration"]:
                d = self.guard.filter(now, {"vibrator": True}, self.relays.states(), self.faults)
                for name, sec in d.pulses.items():
                    self.pulser.start(name, sec)
            if p["alert"]:
                self._alert(now, p["alert"])
            self.hive.reset()

        if now.hour == self.scan_hour and day >= self.harvest_day and "scan" not in self.done_jobs:
            self.done_jobs.add("scan")
            try:
                ripe = plan_harvest(self.camera.capture_fruits())
            except Exception as e:
                self._alert(now, f"카메라 촬영 실패: {e}")
                return
            ds = now.date().isoformat()
            for f in ripe:
                self.db.con.execute("INSERT OR REPLACE INTO fruit VALUES (?,?,?,?,?,?,?)",
                                    (f"{self.db.batch_id}-{ds}-{f.fruit_id}", self.db.batch_id, f.truss, None,
                                     round(red_ratio(f.pixels), 2), f.stage, ds))
            if ripe:
                self.db.con.execute("INSERT INTO harvest_log (batch_id, date, fruit_count, est_weight_g) "
                                    "VALUES (?,?,?,?)", (self.db.batch_id, ds, len(ripe), len(ripe) * FRUIT_WEIGHT_G))
                self._alert(now, f"수확 지시: 완숙 {len(ripe)}개 (송이 번호 순)", "INFO")

    def finish_day(self, d: date):
        """자정: 하루 요약을 남기고 빛 계산을 새로 시작한다."""
        day = (d - self.sow).days
        if self.samples:
            self.db.log_daily(day, {
                "stage": self.stage(day).name,
                "avg_temp": round(sum(self.temps) / len(self.temps), 2),
                "temp_in_range_pct": round(self.in_range / self.samples * 100, 1),
                "dli": round(self.light.dli_today, 1), "led_hours": round(self.led_minutes / 60, 1),
                "ec": self.last_ec, "ph": self.last_ph})
        self.light.reset_day()
        self._reset_day_stats()

    def heartbeat(self, now):
        """감시용 신호. 여기서 실패해도 제어는 멈추지 않는다 (dry-run 시험에서 찾은 문제)."""
        try:
            if self.heartbeat_file:
                os.makedirs(os.path.dirname(self.heartbeat_file) or ".", exist_ok=True)
                with open(self.heartbeat_file, "w") as f:
                    f.write(now.isoformat())
            sd_notify("WATCHDOG=1")
        except OSError as e:
            log.warning("heartbeat 기록 실패: %s", e)

    # ---- 계속 돌기 / 멈추기
    def run_forever(self, max_ticks: int = None):
        signal.signal(signal.SIGTERM, lambda *_: self.stop.set())
        signal.signal(signal.SIGINT, lambda *_: self.stop.set())
        sd_notify("READY=1")
        n = 0
        try:
            while not self.stop.is_set() and (max_ticks is None or n < max_ticks):
                try:
                    self.tick()
                except Exception:
                    log.exception("제어 주기 오류 — 모든 장치를 끄고 다음 주기에 다시 시도")
                    self.relays.all_off()
                n += 1
                self.clock.sleep_until(next_boundary(self.clock.now(), self.interval), self.stop)
        finally:
            self.shutdown()

    def shutdown(self):
        """멈출 때는 언제나 모든 장치를 끈 뒤 기록을 저장한다."""
        self.pulser.cancel()
        self.relays.close()
        self.db.flush()
        self.db.close()
        self.sensors.close()
        log.info("서비스 정지: 모든 장치 꺼짐")


# ---------------------------------------------------------------- 조립
def load_config(path: str) -> dict:
    with open(path, "rb") as f:
        return tomllib.load(f)


def build(cfg: dict, dry_run: bool = False, start: datetime = None, speed: float = 0, db_path: str = None):
    farm = cfg["farm"]
    sow = date.fromisoformat(farm["sow_date"])
    pins = cfg["relay"]["pins"]
    guard = SafetyGuard.from_config(cfg.get("safety", {}))
    if dry_run:
        from smartfarm.hw.mock import MockCamera, MockHive, MockRelayBank, SimSensorBus
        clock = SimClock(start or datetime.combine(sow, datetime.min.time()), speed)
        relays = MockRelayBank(pins)
        sensors = SimSensorBus(clock, relays, sow)
        camera, hive, pulser = MockCamera(), MockHive(), InstantPulser(relays)
    else:
        from smartfarm.hw.camera import CameraFruitDetector, OpenCVSource, PiCameraSource
        from smartfarm.hw.hive import GpioHiveCounter
        from smartfarm.hw.modbus_sensors import ModbusSensorBus, SensorSpec, make_client
        from smartfarm.hw.relay import GpioRelayBank
        clock = RealClock()
        mb = dict(cfg["modbus"])
        sensors = ModbusSensorBus(make_client(mb.pop("transport", "rtu"), **mb),
                                  [SensorSpec(**s) for s in cfg["sensor"]])
        relays = GpioRelayBank(pins, active_high=cfg["relay"].get("active_high", False))
        cam = cfg.get("camera", {})
        source = PiCameraSource() if cam.get("type", "picamera") == "picamera" else OpenCVSource(cam.get("index", 0))
        camera = CameraFruitDetector(source, cam.get("min_area", 300), cam.get("truss_bands", 6), farm.get("photo_dir"))
        hv = cfg.get("hive", {})
        hive = GpioHiveCounter(hv["pin"], hv.get("visits_per_trip", 10))
        pulser = TimerPulser(relays)
    db = attach_db(db_path or farm["db"], sow, farm.get("variety", "방울토마토"), pins)
    return FarmService(cfg, sensors, relays, camera, hive, db, clock, guard, pulser)


def main():
    ap = argparse.ArgumentParser(description="방울토마토 스마트팜 제어 서비스")
    ap.add_argument("--config", default="config/farm.toml")
    ap.add_argument("--dry-run", action="store_true", help="장비 없이 가짜 장치와 가상 시계로 실행")
    ap.add_argument("--days", type=float, default=None, help="dry-run: 며칠치를 돌릴지")
    ap.add_argument("--speed", type=float, default=0, help="dry-run: 한 주기마다 실제로 기다릴 초")
    ap.add_argument("--db", default=None, help="DB 경로 (설정 파일 값 대신)")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cfg = load_config(a.config)
    svc = build(cfg, a.dry_run, speed=a.speed, db_path=a.db)
    ticks = int(a.days * 1440 / svc.interval) if (a.dry_run and a.days) else None
    svc.run_forever(max_ticks=ticks)


if __name__ == "__main__":
    main()
