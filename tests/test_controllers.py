"""핵심 제어 로직 단위 테스트 (NFR-04)."""
from smartfarm.config import stage_for_day
from smartfarm.sensors import is_valid
from smartfarm.controllers import (LightController, ClimateController,
                                   NutrientController, PollinationManager)
from smartfarm.seeding import SeedTray
from smartfarm.harvest import red_ratio, ripeness_stage, Fruit, plan_harvest

GROW = stage_for_day(30)   # 정식·영양생장 단계


# ---- config ----
def test_stage_selection():
    assert stage_for_day(0).name == "발아·육묘"
    assert stage_for_day(25).name == "정식·영양생장"
    assert stage_for_day(55).name == "개화·착과"
    assert stage_for_day(100).name == "과실 비대·수확"


# ---- sensors ----
def test_sensor_range_check():
    assert is_valid("temp", 25)
    assert not is_valid("temp", 85)      # 고장값
    assert not is_valid("ph", 1.0)


# ---- ② light ----
def test_led_on_when_dark_in_photoperiod():
    lc = LightController()
    assert lc.decide(par=0, hour=7, target_dli=18, photoperiod=16) is True


def test_led_off_outside_photoperiod():
    lc = LightController()
    assert lc.decide(par=0, hour=23, target_dli=18, photoperiod=16) is False


def test_led_off_when_dli_reached():
    lc = LightController()
    lc.dli_today = 20
    assert lc.decide(par=50, hour=17, target_dli=18, photoperiod=16) is False


# ---- ③ climate ----
def test_heater_on_when_cold_and_hysteresis():
    cc = ClimateController()
    a = cc.decide(temp=20.0, humidity=70, co2=500, hour=12, stage=GROW)
    assert a["heater"] == 1 and a["cooler"] == 0
    # lo(22)~lo+0.5 사이에서는 직전 상태 유지 (채터링 방지)
    a = cc.decide(temp=22.2, humidity=70, co2=500, hour=12, stage=GROW)
    assert a["heater"] == 1
    a = cc.decide(temp=22.6, humidity=70, co2=500, hour=12, stage=GROW)
    assert a["heater"] == 0


def test_cooler_and_vent_when_hot():
    cc = ClimateController()
    a = cc.decide(temp=29.0, humidity=70, co2=500, hour=13, stage=GROW)
    assert a["cooler"] == 1 and a["vent"] == 1 and a["co2"] == 0


def test_night_uses_night_target():
    cc = ClimateController()
    a = cc.decide(temp=17.0, humidity=70, co2=500, hour=23, stage=GROW)
    assert a["heater"] == 0 and a["cooler"] == 0   # 야간 16~18℃ 범위 내


def test_humidity_control():
    cc = ClimateController()
    assert cc.decide(24, 90, 500, 12, GROW)["dehumidifier"] == 1
    assert cc.decide(24, 50, 500, 12, GROW)["fogger"] == 1


# ---- ④ nutrient ----
def test_nutrient_dosing():
    nc = NutrientController()
    assert nc.decide(1.5, 6.0, GROW)["dose_a_b"] == 1
    assert nc.decide(3.0, 6.0, GROW)["dilute"] == 1
    assert nc.decide(2.2, 7.0, GROW)["dose_acid"] == 1
    assert nc.decide(2.2, 5.0, GROW)["dose_base"] == 1
    assert sum(nc.decide(2.2, 6.0, GROW).values()) == 0


def test_irrigation_schedule_daytime_only():
    nc = NutrientController(irrigations_per_day=6)
    assert nc.irrigate_now(7, 0) is True
    assert nc.irrigate_now(3, 0) is False
    assert nc.irrigate_now(9, 30) is False


# ---- ⑤ pollination ----
def test_vibration_assist_when_bees_inactive():
    pm = PollinationManager()
    r = pm.daily_update(new_flowers=20, avg_bee_visits=5, avg_temp=33, avg_par=500)
    assert r["vibration"] is True          # 고온으로 벌 활동 저하
    r = pm.daily_update(new_flowers=20, avg_bee_visits=5, avg_temp=22, avg_par=500)
    assert r["vibration"] is False


def test_bee_hive_alert():
    pm = PollinationManager()
    r = pm.daily_update(10, avg_bee_visits=0.5, avg_temp=22, avg_par=500)
    assert r["alert"] is not None


# ---- ① seeding ----
def test_germination_window():
    t = SeedTray()
    assert t.update(2, 1.0) == 0           # 4일 전에는 발아 없음
    for d in range(4, 9):
        t.update(d, 1.0)
    assert 0.9 <= t.germination_rate <= 0.96
    assert t.check_environment(30, 90)     # 고온 경보


# ---- ⑥ harvest ----
RED, GREEN = (220, 40, 40), (90, 170, 60)


def test_ripeness_classification():
    assert ripeness_stage(red_ratio([RED] * 9 + [GREEN])) == "완숙(수확)"
    assert ripeness_stage(red_ratio([RED] * 6 + [GREEN] * 4)) == "착색기"
    assert ripeness_stage(red_ratio([GREEN] * 10)) == "녹숙기"
    assert red_ratio([]) == 0.0


def test_harvest_plan_sorted_by_truss():
    fruits = [Fruit("b", 2, [RED] * 10), Fruit("a", 1, [RED] * 10), Fruit("c", 1, [GREEN] * 10)]
    plan = plan_harvest(fruits)
    assert [f.fruit_id for f in plan] == ["a", "b"]


def test_led_not_wasted_on_sunny_morning():
    """[이슈 #1] 맑은 날 아침에는 남은 자연광으로 DLI를 채울 수 있으므로 LED를 켜지 않아야 한다."""
    lc = LightController()
    lc.natural_dli_yesterday = 25.0      # 어제 자연광만으로 25 mol 확보
    assert lc.decide(par=120, hour=7, target_dli=12, photoperiod=16) is False
