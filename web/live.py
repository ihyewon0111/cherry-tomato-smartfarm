"""실시간 실행기: 관제 화면 시연용.

실제 장비 없이 제어 서비스(smartfarm/service.py)를 가짜 장치·가상 시계로 돌린다.
1) DB가 비어 있으면 앞부분(기본 100일)을 기다리지 않고 빠르게 채운다.
2) 그다음부터는 10분짜리 제어 주기를 몇 초(기본 3초)마다 한 번씩 실행한다.
   그래서 관제 화면을 열어 두면 값과 그래프가 실시간처럼 움직인다.
DB가 이미 있으면 마지막 기록 시각 다음부터 이어서 돌린다.

사용법: python web/live.py --warmup-days 100 --speed 3
"""
import argparse
import logging
import os
import sqlite3
import sys
from datetime import datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from smartfarm.service import build, load_config, next_boundary  # noqa: E402

log = logging.getLogger("live")


def last_timestamp(db_path):
    if not os.path.exists(db_path):
        return None
    try:
        con = sqlite3.connect(db_path)
        row = con.execute("SELECT ts FROM sensor_reading ORDER BY reading_id DESC LIMIT 1").fetchone()
        con.close()
    except sqlite3.Error:
        return None
    return datetime.strptime(row[0], "%Y-%m-%d %H:%M") if row else None


def main(argv=None):
    ap = argparse.ArgumentParser(description="관제 화면 시연용 실시간 실행기")
    ap.add_argument("--config", default="config/farm.example.toml")
    ap.add_argument("--db", default=os.environ.get("FARM_DB", "output/farm.db"))
    ap.add_argument("--warmup-days", type=float, default=100, help="처음에 빠르게 채울 날 수")
    ap.add_argument("--speed", type=float, default=3, help="제어 한 주기(10분)를 실제 몇 초마다 돌릴지")
    ap.add_argument("--fresh", action="store_true", help="기존 DB를 지우고 처음부터")
    ap.add_argument("--max-ticks", type=int, default=None, help="시험용: 실시간 단계에서 몇 주기만 돌고 끝냄")
    a = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    if a.fresh and os.path.exists(a.db):
        os.remove(a.db)
    cfg = load_config(a.config)
    last = last_timestamp(a.db)
    svc = build(cfg, dry_run=True, speed=0, db_path=a.db,
                start=(last + timedelta(minutes=10)) if last else None)

    if last is None and a.warmup_days > 0:
        ticks = int(a.warmup_days * 1440 / svc.interval)
        log.info("앞부분 %s일을 빠르게 채우는 중 (%d주기)…", a.warmup_days, ticks)
        for i in range(ticks):
            try:
                svc.tick()
            except Exception:
                log.exception("채우는 중 오류 — 모든 장치를 끄고 계속")
                svc.relays.all_off()
            svc.clock.sleep_until(next_boundary(svc.clock.now(), svc.interval), svc.stop)
            if i and i % 1440 == 0:
                log.info("  %d일째까지 완료", i * svc.interval // 1440)
    else:
        log.info("기존 기록 %s 다음부터 이어서 실행", last)

    svc.clock.speed = a.speed
    log.info("실시간 실행 시작: 10분 주기를 %s초마다 실행 (멈추려면 Ctrl+C)", a.speed)
    svc.run_forever(max_ticks=a.max_ticks)


if __name__ == "__main__":
    main()
