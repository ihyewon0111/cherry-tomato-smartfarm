"""안전장치 시험 (v3.0)."""
from datetime import datetime, timedelta

from smartfarm.safety import SafetyGuard

T0 = datetime(2027, 3, 2, 12, 0)
NAMES = ["heater", "cooler", "vent", "dose_acid", "dose_base", "irrigation"]


def guard():
    return SafetyGuard(interlocks=[["heater", "cooler"], ["dose_acid", "dose_base"]],
                       min_on_minutes={"vent": 20}, min_off_minutes={"vent": 20, "cooler": 20},
                       pulse_seconds={"dose_acid": 3, "dose_base": 3, "irrigation": 120},
                       max_pulses_per_day={"dose_acid": 2},
                       depends={"temp": ["heater", "cooler", "vent"], "ph": ["dose_acid", "dose_base"]})


def off():
    return {n: False for n in NAMES}


def test_interlock_turns_both_off():
    d = guard().filter(T0, {"heater": 1, "cooler": 1}, off())
    assert not d.states["heater"] and not d.states["cooler"]
    assert any("동시 동작 금지" in n for n in d.notes)


def test_min_on_and_off_time_stops_chattering():
    g, cur = guard(), off()
    d = g.filter(T0, {"vent": 1}, cur)
    cur.update(d.states)
    assert cur["vent"]
    d = g.filter(T0 + timedelta(minutes=10), {"vent": 0}, cur)       # 10분 만에 끄려 함
    assert d.states["vent"] is True                                  # 최소 20분 유지
    d = g.filter(T0 + timedelta(minutes=20), {"vent": 0}, cur)
    cur.update(d.states)
    assert cur["vent"] is False
    d = g.filter(T0 + timedelta(minutes=30), {"vent": 1}, cur)       # 끈 지 10분 만에 다시 켜려 함
    assert d.states["vent"] is False


def test_sensor_fault_forces_safe_state():
    d = guard().filter(T0, {"heater": 1, "dose_acid": 1}, off(), faults={"temp", "ph"})
    assert d.states["heater"] is False and "dose_acid" not in d.pulses


def test_fault_overrides_min_on_time():
    g, cur = guard(), off()
    cur.update(g.filter(T0, {"vent": 1}, cur).states)
    d = g.filter(T0 + timedelta(minutes=10), {"vent": 1}, cur, faults={"temp"})
    assert d.states["vent"] is False                                 # 안전이 최소 유지 시간보다 먼저


def test_pulses_and_daily_limit():
    g = guard()
    d1 = g.filter(T0, {"dose_acid": 1, "irrigation": 1}, off())
    assert d1.pulses == {"dose_acid": 3, "irrigation": 120}
    assert "dose_acid" not in d1.states                              # 펄스 장치는 계속 켜 두지 않음
    g.filter(T0 + timedelta(minutes=10), {"dose_acid": 1}, off())
    d3 = g.filter(T0 + timedelta(minutes=20), {"dose_acid": 1}, off())
    assert "dose_acid" not in d3.pulses and len(d3.alerts) == 1      # 한도 2회 초과 → 경보 1번
    d4 = g.filter(T0 + timedelta(minutes=30), {"dose_acid": 1}, off())
    assert d4.alerts == []                                           # 같은 날 경보는 한 번만
    d5 = g.filter(T0 + timedelta(days=1), {"dose_acid": 1}, off())
    assert d5.pulses == {"dose_acid": 3}                             # 다음 날 다시 허용


def test_pulse_pair_requested_together_is_skipped():
    d = guard().filter(T0, {"dose_acid": 1, "dose_base": 1}, off())
    assert d.pulses == {}


def test_emergency_stop():
    cur = {n: True for n in NAMES}
    d = guard().filter(T0, {"heater": 1, "irrigation": 1}, cur, estop=True)
    assert not any(d.states.values()) and d.pulses == {}
