"""벌통 출입 계수기 (FR-05).

벌통 입구에 적외선 빔 센서를 달면 벌이 지나갈 때마다 신호가 한 번 들어온다.
하루 출입 횟수 × '한 번 나가서 들르는 꽃 수'(visits_per_trip) ÷ 핀 꽃 수 = 꽃 하나당 방문 수(추정).
visits_per_trip은 현장에서 몇 번 직접 세어 보고 보정해야 하는 값이다.
"""
from .base import HiveCounter


class GpioHiveCounter(HiveCounter):
    def __init__(self, pin: int, visits_per_trip: float, device_factory=None):
        self.trips = 0
        self.visits_per_trip = visits_per_trip
        if device_factory is None:
            from gpiozero import DigitalInputDevice
            device_factory = lambda p: DigitalInputDevice(p, pull_up=True)   # noqa: E731
        self.device = device_factory(pin)
        self.device.when_activated = self._count

    def _count(self):
        self.trips += 1

    def visits_per_flower(self, open_flowers: int) -> float:
        if open_flowers <= 0:
            return 0.0
        return round(self.trips * self.visits_per_trip / open_flowers, 2)

    def reset(self):
        self.trips = 0
