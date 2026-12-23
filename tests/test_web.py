"""관제 웹(v2.0) 시험: 가짜 장치로 3일치 기록을 만든 뒤 화면·API·관리자 사이트를 확인한다."""
import os
import sys
from datetime import datetime

import pytest

django = pytest.importorskip("django")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("web")
    farm_db, web_db = str(tmp / "farm.db"), str(tmp / "web.db")

    # 1) 제어 서비스를 가짜 장치로 3일 돌려 스마트팜 DB를 채운다
    sys.path.insert(0, ROOT)
    from smartfarm.service import build, load_config
    cfg = load_config(os.path.join(ROOT, "config", "farm.example.toml"))
    svc = build(cfg, dry_run=True, db_path=farm_db)
    svc.run_forever(max_ticks=3 * 144)
    import sqlite3
    con = sqlite3.connect(farm_db)                    # 화면 확인용 경보 2건 (주의 1, 알림 1)
    con.execute("INSERT INTO alert (zone_id, ts, level, message) VALUES (1, '2027-03-04 13:00', 'WARN', '고온 28.1°C')")
    con.execute("INSERT INTO alert (zone_id, ts, level, message) VALUES (1, '2027-03-04 09:00', 'INFO', '수확 지시')")
    con.commit()
    con.close()

    # 2) 웹 설정 후 관리자 계정 생성
    os.environ.update(FARM_DB=farm_db, WEB_DB=web_db, DJANGO_SETTINGS_MODULE="farmweb.settings",
                      DJANGO_ALLOWED_HOSTS="testserver")
    sys.path.insert(0, os.path.join(ROOT, "web"))
    django.setup()
    from django.contrib.auth.models import User
    from django.core.management import call_command
    call_command("migrate", verbosity=0)
    User.objects.create_superuser("admin", "admin@example.com", "pw")

    from django.test import Client
    c = Client()
    c.farm_db = farm_db
    return c


def login(c):
    c.login(username="admin", password="pw")


def test_login_required(client):
    client.logout()
    r = client.get("/")
    assert r.status_code == 302 and "/admin/login/" in r["Location"]
    assert client.get("/api/status/").status_code == 302


def test_dashboard_page(client):
    login(client)
    html = client.get("/").content.decode()
    assert "방울토마토 스마트팜 관제" in html and "monitor/vendor/chart.umd.min.js" in html


def test_status_api(client):
    login(client)
    s = client.get("/api/status/").json()
    assert s["ready"] and s["day"] == 3 and s["stage"] == "발아·육묘"
    assert [x["kind"] for x in s["sensors"]] == ["temp", "humidity", "co2", "par", "ec", "ph"]
    assert len(s["actuators"]) == 13                 # 기본 12종 + 진동수분기
    temp = s["sensors"][0]
    night = not (6 <= datetime.strptime(s["now"], "%Y-%m-%d %H:%M").hour < 20)
    assert temp["target"] == ([20, 22] if night else [25, 28])
    assert s["alert_count"] == 1 and s["alerts"][0]["level"] == "WARN"   # 알림(INFO)은 화면 경보에서 제외
    assert len(s["summary"]) == 2                    # 하루가 끝난 날만 요약이 있음


def test_series_api(client):
    login(client)
    for h, n in ((6, 36), (24, 144), (72, 432)):     # 10분마다 1개: 6시간=36개
        d = client.get(f"/api/series/?hours={h}").json()
        assert d["hours"] == h and len(d["labels"]) == n
    d = client.get("/api/series/?hours=24").json()
    for t, lo in zip(d["labels"], d["series"]["temp_min"]):
        hour = int(t[11:13])
        assert lo == (25 if 6 <= hour < 20 else 20)  # 시각마다 낮/밤 목표선
    assert client.get("/api/series/?hours=999").json()["hours"] == 24


def test_alert_ack(client):
    login(client)
    s = client.get("/api/status/").json()
    aid = s["alerts"][0]["id"]
    assert client.get(f"/api/alerts/{aid}/ack/").status_code == 405       # GET으로는 못 바꿈
    assert client.post(f"/api/alerts/{aid}/ack/").json()["ok"]
    assert client.get("/api/status/").json()["alert_count"] == 0
    assert client.post("/api/alerts/99999/ack/").status_code == 404


def test_admin_target_edit_reaches_service(client):
    """관리자 사이트에서 고친 목표값을 제어 서비스가 다음 주기에 읽는다."""
    login(client)
    url = "/admin/monitor/stagetarget/1/change/"
    assert client.get(url).status_code == 200
    form = {"start_day": 0, "day_temp_min": 24, "day_temp_max": 27, "night_temp_min": 19, "night_temp_max": 21,
            "hum_min": 85, "hum_max": 95, "ec_min": 1.0, "ec_max": 1.5, "ph_min": 6.2, "ph_max": 5.8,  # pH 뒤바뀜
            "dli_target": 12, "photoperiod": 16}
    assert client.post(url, form).status_code == 302
    from smartfarm.db import FarmDB
    from smartfarm.service import load_stages
    db = FarmDB(client.farm_db)
    first = load_stages(db)[0][1]
    db.con.close()
    assert first.day_temp == (24, 27) and first.night_temp == (19, 21)
    assert first.ph == (5.8, 6.2)                    # 최저·최고가 뒤바뀐 입력은 바로잡아 저장


def test_admin_records_read_only(client):
    login(client)
    for name in ("sensorreading", "controllog", "dailysummary", "pollinationlog", "harvestlog", "fruit"):
        assert client.get(f"/admin/monitor/{name}/").status_code == 200
        assert client.get(f"/admin/monitor/{name}/add/").status_code == 403
    assert client.get("/admin/monitor/stagetarget/add/").status_code == 403
    assert client.get("/admin/monitor/alert/add/").status_code == 403
