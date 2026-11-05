"""통합 제어 루프: 센서 → 판단 → 구동 → 기록 (FR-07, FR-08).

사용법: python -m smartfarm.main --days 90
"""
import argparse
import csv
import json
import os
import random

from smartfarm.config import CONTROL_INTERVAL_MIN, stage_for_day
from smartfarm.sensors import GreenhouseSimulator, is_valid
from smartfarm.controllers import (LightController, ClimateController,
                                   NutrientController, PollinationManager)
from smartfarm.seeding import SeedTray
from smartfarm.harvest import Fruit, plan_harvest


def fake_fruit_pixels(rng, maturity: float, n=50):
    """시뮬레이션용 과실 픽셀 생성 (maturity 0~1)."""
    pix = []
    for _ in range(n):
        if rng.random() < maturity:
            pix.append((rng.randint(180, 240), rng.randint(20, 80), rng.randint(20, 60)))
        else:
            pix.append((rng.randint(60, 120), rng.randint(140, 200), rng.randint(40, 90)))
    return pix


def run(days: int = 120, seed: int = 42, out_dir: str = "output") -> dict:
    os.makedirs(out_dir, exist_ok=True)
    rng = random.Random(seed)
    sim = GreenhouseSimulator(seed)
    light, climate, nutrient, polli = (LightController(), ClimateController(),
                                       NutrientController(), PollinationManager())
    tray = SeedTray()
    actions = {}
    daily_rows, alerts, harvested_total = [], [], 0
    fruits_on_plant = []  # (생성일, 성숙속도)

    for day in range(days):
        stage = stage_for_day(day)
        light.reset_day()
        temps, in_range, led_minutes, pars = [], 0, 0, []
        steps = 24 * 60 // CONTROL_INTERVAL_MIN
        for s in range(steps):
            minute_of_day = s * CONTROL_INTERVAL_MIN
            hour = minute_of_day / 60
            r = sim.step(hour, day, actions)
            # 센서 이상값 검사 (NFR-02)
            for name in ("temp", "humidity", "ec", "ph"):
                if not is_valid(name, getattr(r, name)):
                    alerts.append({"day": day, "hour": hour, "msg": f"{name} 센서 이상"})
            actions = climate.decide(r.temp, r.humidity, r.co2, hour, stage)
            actions.update(nutrient.decide(r.ec, r.ph, stage))
            led = light.decide(r.par, hour, stage.dli_target, stage.photoperiod)
            led_minutes += CONTROL_INTERVAL_MIN if led else 0
            is_day = 6 <= hour < 20
            lo, hi = stage.day_temp if is_day else stage.night_temp
            temps.append(r.temp)
            pars.append(r.par)
            in_range += 1 if lo - 1 <= r.temp <= hi + 1 else 0
            if r.temp > hi + 5:  # FR-08 고온 경보
                alerts.append({"day": day, "hour": round(hour, 1), "msg": f"고온 {r.temp}℃"})

        avg_temp = sum(temps) / len(temps)
        row = {"day": day, "stage": stage.name, "avg_temp": round(avg_temp, 2),
               "temp_in_range_pct": round(in_range / steps * 100, 1),
               "dli": round(light.dli_today, 1), "led_hours": round(led_minutes / 60, 1),
               "ec": r.ec, "ph": r.ph}

        if stage.name == "발아·육묘" and day < 10:
            row["germinated"] = tray.update(day, env_ok_ratio=0.97)

        if day >= 50:  # 개화 시작
            visits = rng.uniform(1.5, 6)
            p = polli.daily_update(rng.randint(15, 30), visits, avg_temp,
                                   sum(pars) / len(pars) * 2)
            row.update({"pollinated": p["pollinated_today"], "vibration": p["vibration"]})
            fruits_on_plant += [(day, rng.uniform(0.04, 0.07)) for _ in range(p["pollinated_today"])]
            if p["alert"]:
                alerts.append({"day": day, "msg": p["alert"]})

        if day >= 70:  # 수확기
            fruits = []
            for i, (born, speed) in enumerate(fruits_on_plant):
                maturity = max(0.0, min(1.0, (day - born - 25) * speed))
                fruits.append(Fruit(f"F{born}-{i}", truss=born // 7, pixels=fake_fruit_pixels(rng, maturity)))
            ripe = plan_harvest(fruits)
            ripe_ids = {f.fruit_id for f in ripe}
            fruits_on_plant = [fp for i, fp in enumerate(fruits_on_plant)
                               if f"F{fp[0]}-{i}" not in ripe_ids]
            harvested_total += len(ripe)
            row["harvested"] = len(ripe)
        daily_rows.append(row)

    keys = sorted({k for r in daily_rows for k in r}, key=lambda k: list(daily_rows[-1]).index(k)
                  if k in daily_rows[-1] else 99)
    with open(os.path.join(out_dir, "daily_report.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=keys)
        w.writeheader()
        w.writerows(daily_rows)
    summary = {
        "days": days,
        "germination_rate": round(tray.germination_rate * 100, 1),
        "avg_temp_in_range_pct": round(sum(r["temp_in_range_pct"] for r in daily_rows) / days, 1),
        "avg_dli": round(sum(r["dli"] for r in daily_rows) / days, 1),
        "total_led_hours": round(sum(r["led_hours"] for r in daily_rows), 1),
        "total_pollinated": polli.pollinated,
        "vibration_days": polli.vibration_runs,
        "total_harvested": harvested_total,
        "alerts": len(alerts),
    }
    with open(os.path.join(out_dir, "summary.json"), "w", encoding="utf-8") as f:
        json.dump({"summary": summary, "alerts_sample": alerts[:20]}, f, ensure_ascii=False, indent=2)
    return summary


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="방울토마토 스마트팜 시뮬레이션")
    ap.add_argument("--days", type=int, default=120)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()
    s = run(args.days, args.seed)
    for k, v in s.items():
        print(f"{k:>24}: {v}")
