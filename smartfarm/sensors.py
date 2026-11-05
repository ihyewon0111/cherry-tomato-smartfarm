"""센서 계층: 실제 하드웨어 대신 재현 가능한 시뮬레이터를 제공한다.

실제 구축 시 이 클래스만 교체(예: Modbus/RS-485 센서 드라이버)하면
제어 로직은 그대로 재사용된다 (NFR-03).
"""
import math
import random
from dataclasses import dataclass

# 센서 물리적 측정 범위 — 범위 밖 값은 고장으로 간주 (NFR-02)
VALID_RANGE = {
    "temp": (-10.0, 60.0),
    "humidity": (0.0, 100.0),
    "co2": (200.0, 3000.0),
    "par": (0.0, 2500.0),
    "ec": (0.0, 10.0),
    "ph": (3.0, 10.0),
}


@dataclass
class Reading:
    temp: float       # 실내 온도 ℃
    humidity: float   # 상대습도 %
    co2: float        # ppm
    par: float        # 광합성유효광량자속밀도 µmol/m²/s (자연광)
    ec: float         # 양액 EC dS/m
    ph: float         # 양액 pH


def is_valid(name: str, value: float) -> bool:
    lo, hi = VALID_RANGE[name]
    return lo <= value <= hi


class GreenhouseSimulator:
    """하루 주기 외기 변화 + 제어 효과를 반영하는 간단한 온실 모델."""

    def __init__(self, seed: int = 42):
        self.rng = random.Random(seed)
        self.temp = 20.0
        self.humidity = 70.0
        self.co2 = 420.0
        self.ec = 2.0
        self.ph = 6.0

    def outside_temp(self, hour: float, day: int) -> float:
        seasonal = 12 + 6 * math.sin(day / 365 * 2 * math.pi)
        return seasonal + 7 * math.sin((hour - 9) / 24 * 2 * math.pi)

    def sunlight_par(self, hour: float) -> float:
        if 6 <= hour <= 19:
            peak = 900 * math.sin((hour - 6) / 13 * math.pi)
            cloud = self.rng.uniform(0.4, 1.0)
            return max(0.0, peak * cloud)
        return 0.0

    def step(self, hour: float, day: int, actions: dict) -> Reading:
        """제어 동작(actions)을 반영해 10분 뒤 상태를 계산."""
        out = self.outside_temp(hour, day)
        par = self.sunlight_par(hour)
        # 온도: 외기로 수렴 + 일사 가열 + 냉난방
        self.temp += 0.15 * (out - self.temp) + par * 0.002
        self.temp += actions.get("heater", 0) * 1.2
        self.temp -= actions.get("cooler", 0) * 1.0
        self.temp -= actions.get("vent", 0) * 0.6
        # 습도: 증산 + 환기/제습
        self.humidity += 1.5 - actions.get("vent", 0) * 3 - actions.get("dehumidifier", 0) * 4
        self.humidity += actions.get("fogger", 0) * 5
        self.humidity = min(100, max(20, self.humidity + self.rng.uniform(-1, 1)))
        # 양액: 식물 흡수로 EC 서서히 상승, pH 상승
        self.ec += 0.01 + actions.get("dose_a_b", 0) * 0.15 - actions.get("dilute", 0) * 0.2
        self.ph += 0.01 + actions.get("dose_base", 0) * 0.1 - actions.get("dose_acid", 0) * 0.1
        self.co2 += -15 if par > 100 else 10
        self.co2 += actions.get("co2", 0) * 60 + actions.get("vent", 0) * (420 - self.co2) * 0.3
        self.co2 = max(250, self.co2)
        return Reading(
            temp=round(self.temp + self.rng.gauss(0, 0.2), 2),
            humidity=round(self.humidity, 1),
            co2=round(self.co2),
            par=round(par, 1),
            ec=round(self.ec, 2),
            ph=round(self.ph, 2),
        )
