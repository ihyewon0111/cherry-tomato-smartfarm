"""제어 서비스 시험 (v3.0): 가짜 장치 + 가상 시계로 실제 서비스 코드를 그대로 돌린다."""
import copy
import math
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from smartfarm.service import attach_db, build, in_switch_grace, load_config, next_boundary

CFG = load_config(str(Path(__file__).resolve().parents[1] / "config" / "farm.example.toml"))


def make(tmp_path, cfg=None, start=None):
    cfg = copy.deepcopy(cfg or CFG)
    cfg["farm"]["heartbeat_file"] = str(tmp_path / "hb" / "heartbeat")
    cfg["farm"]["estop_file"] = str(tmp_path / "estop")
    return build(cfg, dry_run=True, start=start, db_path=str(tmp_path / "farm.db"))


def run(svc, ticks):
    both_on = 0
    for _ in range(ticks):
        svc.tick()
        s = svc.relays.states()
        both_on += s["heater"] and s["cooler"]
        svc.clock.t = next_boundary(svc.clock.now(), svc.interval)
    return both_on


def test_one_day_runs_and_summarises(tmp_path):
    svc = make(tmp_path)
    assert run(svc, 145) == 0                                  # 난방·냉방이 동시에 켜진 적 없음
    svc.shutdown()
    db = sqlite3.connect(tmp_path / "farm.db")
    assert db.execute("SELECT COUNT(*) FROM sensor_reading").fetchone()[0] == 145 * 6
    assert db.execute("SELECT COUNT(*) FROM daily_summary").fetchone()[0] == 1
    assert (tmp_path / "hb" / "heartbeat").exists()


def test_restart_continues_same_batch(tmp_path):
    db1 = attach_db(str(tmp_path / "f.db"), datetime(2027, 3, 2).date(), "x", ["heater", "vibrator"])
    b1 = db1.batch_id
    db1.close()
    db2 = attach_db(str(tmp_path / "f.db"), datetime(2027, 3, 2).date(), "x", ["heater", "vibrator"])
    assert db2.batch_id == b1 and "vibrator" in db2.actuator_ids
    db2.close()


def test_sensor_fault_alert_and_safe_state(tmp_path):
    svc = make(tmp_path)
    run(svc, 3)
    svc.sensors.override = {"temp": math.nan}
    run(svc, 3)
    assert not svc.relays.get("heater") and not svc.relays.get("cooler")
    svc.sensors.override = {}
    run(svc, 1)
    svc.shutdown()
    rows = sqlite3.connect(tmp_path / "farm.db").execute("SELECT level, message FROM alert").fetchall()
    assert [r for r in rows if r[1].startswith("temp 센서 이상")][0][0] == "CRITICAL"
    assert len([r for r in rows if r[1].startswith("temp 센서 이상")]) == 1   # 10분마다 반복하지 않음
    assert ("INFO", "temp 센서 회복") in rows


def test_emergency_stop_file(tmp_path):
    svc = make(tmp_path)
    run(svc, 6)
    (tmp_path / "estop").write_text("")
    run(svc, 1)
    assert not any(svc.relays.states().values())
    svc.shutdown()


def test_stage_targets_read_from_db(tmp_path):
    svc = make(tmp_path)
    svc.db.con.execute("UPDATE stage_target SET day_temp_max = 30.5 WHERE stage_id = 1")
    assert svc.stage(0).day_temp[1] == 30.5                    # 관리자 사이트 수정이 다음 주기에 반영
    svc.shutdown()


def test_pollination_and_harvest_jobs(tmp_path):
    sow = datetime.fromisoformat(CFG["farm"]["sow_date"])
    svc = make(tmp_path, start=sow + timedelta(days=75, hours=8, minutes=50))
    run(svc, 24)                                               # 08:50 → 12:40
    svc.shutdown()
    db = sqlite3.connect(tmp_path / "farm.db")
    assert db.execute("SELECT fruit_count FROM harvest_log").fetchall() == [(3,)]   # 가짜 카메라: 완숙 3개
    assert db.execute("SELECT COUNT(*) FROM pollination_log").fetchone()[0] == 1


def test_high_temp_alert_grace_after_day_night_switch():
    assert in_switch_grace(20 * 60) and in_switch_grace(20 * 60 + 20)
    assert not in_switch_grace(20 * 60 + 30) and not in_switch_grace(14 * 60)


def test_min_times_reduce_vent_chattering(tmp_path):
    days = 5
    with_guard = make(tmp_path / "a")
    run(with_guard, days * 144)
    no_min = copy.deepcopy(CFG)
    no_min["safety"]["min_on_minutes"], no_min["safety"]["min_off_minutes"] = {}, {}
    without = make(tmp_path / "b", cfg=no_min)
    run(without, days * 144)
    a, b = with_guard.relays.switches["vent"], without.relays.switches["vent"]
    print(f"\n환기창 켜짐 횟수 {days}일: 최소 유지 시간 있음 {a}회 / 없음 {b}회")
    assert a < b
    with_guard.shutdown()
    without.shutdown()


@pytest.fixture(autouse=True)
def _mkdirs(tmp_path):
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
