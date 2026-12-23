"""관제 화면과, 화면이 5초마다 부르는 JSON API.

'지금'은 컴퓨터 시계가 아니라 DB에 마지막으로 기록된 측정 시각으로 정한다.
그래야 가상 시계로 돌리는 시연(dry-run)과 실제 온실에서 똑같이 동작한다.
"""
from datetime import date, datetime, timedelta

from django.contrib.auth.decorators import login_required
from django.db.models import Sum
from django.http import Http404, JsonResponse
from django.shortcuts import render
from django.views.decorators.http import require_POST

from smartfarm.config import DAY_END_HOUR, DAY_START_HOUR

from .models import (Actuator, Alert, ControlLog, CropBatch, DailySummary, Farm, HarvestLog,
                     PollinationLog, Sensor, SensorReading, StageTarget)

TS_FMT = "%Y-%m-%d %H:%M"
SERIES_HOURS = (6, 24, 72)
ACTUATOR_LABELS = {
    "heater": "난방기", "cooler": "냉방기", "vent": "환기창", "dehumidifier": "제습기",
    "fogger": "분무기", "co2": "CO₂ 공급", "dose_a_b": "비료 투입", "dilute": "희석",
    "dose_acid": "산 투입", "dose_base": "알칼리 투입", "irrigation": "관수", "led": "LED 보광",
    "vibrator": "진동수분기",
}
SENSOR_LABELS = {"temp": "온도", "humidity": "습도", "co2": "CO₂", "par": "빛(PAR)", "ec": "양액 EC", "ph": "양액 pH"}
SENSOR_ORDER = ["temp", "humidity", "co2", "par", "ec", "ph"]


# ------------------------------------------------------------------ 계산 도우미
def latest_ts():
    row = SensorReading.objects.order_by("-reading_id").values_list("ts", flat=True).first()
    return datetime.strptime(row, TS_FMT) if row else None


def current_batch():
    return CropBatch.objects.order_by("-batch_id").first()


def stages():
    return list(StageTarget.objects.order_by("start_day"))


def stage_for(day_index, stage_list):
    """재배 일수(0부터)에 맞는 생육 단계. smartfarm.config.stage_for_day와 같은 규칙이다."""
    cur = stage_list[0] if stage_list else None
    for s in stage_list:
        if day_index >= s.start_day:
            cur = s
    return cur


def is_daytime(t):
    return DAY_START_HOUR <= t.hour < DAY_END_HOUR


def temp_target(stage, t):
    if stage is None:
        return None
    return ((stage.day_temp_min, stage.day_temp_max) if is_daytime(t)
            else (stage.night_temp_min, stage.night_temp_max))


def targets_for(stage, t):
    if stage is None:
        return {}
    return {"temp": temp_target(stage, t), "humidity": (stage.hum_min, stage.hum_max),
            "ec": (stage.ec_min, stage.ec_max), "ph": (stage.ph_min, stage.ph_max),
            "co2": None, "par": None}


def judge(value, valid, target):
    if value is None:
        return "none"
    if not valid:
        return "fault"
    if target and target[0] is not None and not (target[0] <= value <= target[1]):
        return "out"
    return "ok"


# ------------------------------------------------------------------ 화면
@login_required
def dashboard(request):
    farm = Farm.objects.first()
    return render(request, "monitor/dashboard.html", {"farm": farm, "series_hours": SERIES_HOURS})


# ------------------------------------------------------------------ API
@login_required
def api_status(request):
    now, batch = latest_ts(), current_batch()
    if now is None or batch is None:
        return JsonResponse({"ready": False})
    sow = date.fromisoformat(batch.sow_date)
    day_index = (now.date() - sow).days
    st_list = stages()
    stage = stage_for(day_index, st_list)
    targets = targets_for(stage, now)

    sensors = []
    for s in Sensor.objects.all():
        r = SensorReading.objects.filter(sensor=s).order_by("-ts").values("value", "is_valid", "ts").first()
        value = r["value"] if r else None
        sensors.append({
            "kind": s.kind, "label": SENSOR_LABELS.get(s.kind, s.kind), "unit": s.unit,
            "value": value, "ts": r["ts"] if r else None, "target": targets.get(s.kind),
            "status": judge(value, r["is_valid"] if r else True, targets.get(s.kind)),
        })
    sensors.sort(key=lambda x: SENSOR_ORDER.index(x["kind"]) if x["kind"] in SENSOR_ORDER else 99)

    actuators = []
    for a in Actuator.objects.order_by("actuator_id"):
        last = ControlLog.objects.filter(actuator=a).order_by("-ts", "-log_id").values("state", "reason", "ts").first()
        actuators.append({"kind": a.kind, "label": ACTUATOR_LABELS.get(a.kind, a.kind),
                          "on": bool(last and last["state"]), "since": last["ts"] if last else None,
                          "reason": last["reason"] if last else ""})

    # 수확 지시 같은 알림(INFO)은 관리자 사이트에서만 보고, 화면에는 주의·심각 경보만 띄운다
    open_alerts = Alert.objects.filter(acknowledged=False).exclude(level="INFO").order_by("-ts", "-alert_id")
    harvest_by_date = dict(HarvestLog.objects.filter(batch=batch).values("date")
                           .annotate(n=Sum("fruit_count")).values_list("date", "n"))
    summary = [{
        "date": d.date, "stage": d.stage.name if d.stage else "", "avg_temp": d.avg_temp,
        "in_range": d.temp_in_range_pct, "dli": d.dli, "led_hours": d.led_hours,
        "harvest": harvest_by_date.get(d.date, 0),
    } for d in DailySummary.objects.filter(batch=batch).select_related("stage").order_by("-date")[:7]]

    return JsonResponse({
        "ready": True,
        "now": now.strftime(TS_FMT),
        "is_day": is_daytime(now),
        "day": day_index + 1,                       # 파종일 = 재배 1일째
        "stage": stage.name if stage else "",
        "variety": batch.variety,
        "pollinated_total": PollinationLog.objects.filter(batch=batch).aggregate(n=Sum("pollinated"))["n"] or 0,
        "harvest_total": HarvestLog.objects.filter(batch=batch).aggregate(n=Sum("fruit_count"))["n"] or 0,
        "sensors": sensors,
        "actuators": actuators,
        "alerts": [{"id": a.alert_id, "ts": a.ts, "level": a.level, "message": a.message}
                   for a in open_alerts[:10]],
        "alert_count": open_alerts.count(),
        "summary": summary,
    })


@login_required
def api_series(request):
    """최근 N시간(6·24·72) 추이. 온도 목표선은 시각마다 낮/밤·생육 단계에 맞춰 계산해 함께 보낸다."""
    try:
        hours = int(request.GET.get("hours", 24))
    except ValueError:
        hours = 24
    if hours not in SERIES_HOURS:
        hours = 24
    now, batch = latest_ts(), current_batch()
    if now is None or batch is None:
        return JsonResponse({"labels": [], "series": {}})
    since = (now - timedelta(hours=hours)).strftime(TS_FMT)
    kinds = ["temp", "humidity", "par", "ec", "ph"]
    rows = (SensorReading.objects.filter(ts__gt=since, sensor__kind__in=kinds)
            .values_list("ts", "sensor__kind", "value", "is_valid").order_by("ts"))
    by_ts = {}
    for ts, kind, value, valid in rows:
        by_ts.setdefault(ts, {})[kind] = value if valid else None   # 이상값은 그래프에서 끊어 표시
    labels = sorted(by_ts)
    series = {k: [by_ts[t].get(k) for t in labels] for k in kinds}

    sow, st_list = date.fromisoformat(batch.sow_date), stages()
    lo, hi = [], []
    for t in labels:
        dt = datetime.strptime(t, TS_FMT)
        tt = temp_target(stage_for((dt.date() - sow).days, st_list), dt)
        lo.append(tt[0] if tt else None)
        hi.append(tt[1] if tt else None)
    series["temp_min"], series["temp_max"] = lo, hi
    return JsonResponse({"hours": hours, "labels": labels, "series": series})


@login_required
@require_POST
def api_ack(request, alert_id):
    n = Alert.objects.filter(alert_id=alert_id).update(acknowledged=True)
    if not n:
        raise Http404("경보가 없습니다")
    return JsonResponse({"ok": True, "id": alert_id})
