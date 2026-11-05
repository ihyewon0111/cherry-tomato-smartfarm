"""DB 계층 테스트 (v1.1): 스키마 생성, 상태변화만 기록, 외래키, 시뮬레이션 저장 결과."""
import sqlite3
import pytest
from smartfarm.config import STAGES
from smartfarm.sensors import VALID_RANGE, Reading, is_valid
from smartfarm.db import FarmDB
from smartfarm.main import run


def make_db():
    db = FarmDB(":memory:")
    db.init_master(STAGES, VALID_RANGE)
    return db


def test_schema_has_13_tables():
    db = make_db()
    assert len(db.table_counts()) == 13


def test_master_data_loaded():
    c = make_db().table_counts()
    assert c["stage_target"] == 4 and c["sensor"] == 6 and c["crop_batch"] == 1


def test_control_log_records_only_state_changes():
    db = make_db()
    db.log_actions(0, 0, {"heater": 1})
    db.log_actions(0, 10, {"heater": 1})   # 변화 없음 → 기록 안 함
    db.log_actions(0, 20, {"heater": 0})
    assert db.table_counts()["control_log"] == 2


def test_invalid_reading_flagged():
    db = make_db()
    db.log_readings(0, 0, Reading(99.0, 50, 400, 0, 2.0, 6.0), is_valid)   # 온도 99℃ = 범위 밖
    db.flush()
    bad = db.con.execute("SELECT COUNT(*) FROM sensor_reading WHERE is_valid=0").fetchone()[0]
    assert bad == 1


def test_foreign_key_enforced():
    db = make_db()
    with pytest.raises(sqlite3.IntegrityError):
        db.con.execute("INSERT INTO control_log (actuator_id, ts, state) VALUES (999, 'x', 1)")


def test_simulation_persists_to_db(tmp_path):
    path = tmp_path / "farm.db"
    s = run(days=100, out_dir=str(tmp_path), db_path=str(path))
    con = sqlite3.connect(path)
    assert con.execute("SELECT COUNT(*) FROM daily_summary").fetchone()[0] == 100
    # 착과(50일~) 후 숙기까지 약 35일 → 100일이어야 수확 기록이 생긴다 (75일 테스트 실패 후 수정)
    assert s["total_harvested"] > 0
    assert con.execute("SELECT COALESCE(SUM(fruit_count), 0) FROM harvest_log").fetchone()[0] == s["total_harvested"]
