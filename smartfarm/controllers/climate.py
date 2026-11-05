"""③ 온도 유지 → 온습도·CO₂ 제어 (FR-03).

히스테리시스(dead band) 방식 ON/OFF 제어로 장비의 잦은 반복 동작(채터링)을 막는다.
"""
from smartfarm.config import DAY_START_HOUR, DAY_END_HOUR

HYSTERESIS = 0.5  # ℃


class ClimateController:
    def __init__(self):
        self.heater = 0
        self.cooler = 0

    def decide(self, temp: float, humidity: float, co2: float, hour: float, stage) -> dict:
        is_day = DAY_START_HOUR <= hour < DAY_END_HOUR
        lo, hi = stage.day_temp if is_day else stage.night_temp

        # 난방: lo 아래로 떨어지면 ON, lo+H 이상이면 OFF
        if temp < lo:
            self.heater = 1
        elif temp >= lo + HYSTERESIS:
            self.heater = 0
        # 냉방: hi 초과 시 ON, hi-H 이하이면 OFF
        if temp > hi:
            self.cooler = 1
        elif temp <= hi - HYSTERESIS:
            self.cooler = 0

        h_lo, h_hi = stage.humidity
        vent = 1 if (humidity > h_hi or temp > hi + 2) else 0
        dehum = 1 if humidity > h_hi + 5 else 0
        fogger = 1 if humidity < h_lo else 0
        co2_on = 1 if (is_day and co2 < 600 and not vent) else 0  # 주간 CO₂ 시비
        return {"heater": self.heater, "cooler": self.cooler, "vent": vent,
                "dehumidifier": dehum, "fogger": fogger, "co2": co2_on}
