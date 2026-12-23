"""가짜 장치: 실제 장비 없이 제어 서비스 전체를 돌려 보는 데 쓴다 (시험, 시연, --dry-run).

SimSensorBus는 기존 GreenhouseSimulator를 감싸서, 가짜 릴레이의 현재 상태가 온실에 반영되게 한다.
"""
import random

from smartfarm.harvest import Fruit
from smartfarm.sensors import GreenhouseSimulator, Reading

from .base import ActuatorBank, FruitCamera, HiveCounter, SensorBus


class MockRelayBank(ActuatorBank):
    def __init__(self, names):
        self.names = tuple(names)
        self._on = {n: False for n in self.names}
        self.switches = {n: 0 for n in self.names}   # 켜진 횟수 (채터링 확인용)
        self.history = []                            # (이름, 켬/끔)
        self.recent_on = set()                       # 지난 읽기 이후 한 번이라도 켜진 장치 (펄스 포함)

    def set(self, name, on):
        if name not in self._on:
            return
        if on and not self._on[name]:
            self.switches[name] += 1
        if on:
            self.recent_on.add(name)
        if on != self._on[name]:
            self.history.append((name, on))
        self._on[name] = on

    def get(self, name):
        return self._on[name]


class SimSensorBus(SensorBus):
    def __init__(self, clock, relays: ActuatorBank, sow_date, seed: int = 42):
        self.sim, self.clock, self.relays, self.sow_date = GreenhouseSimulator(seed), clock, relays, sow_date
        self.override = {}                           # 시험용: {"temp": nan} 처럼 고장 흉내

    def read(self) -> Reading:
        now = self.clock.now()
        day = (now.date() - self.sow_date).days
        hour = now.hour + now.minute / 60
        # 지금 켜져 있거나, 지난 10분 동안 펄스로 잠깐 돌았던 장치를 온실에 반영
        recent = getattr(self.relays, "recent_on", set())
        actions = {n: int(on or n in recent) for n, on in self.relays.states().items()}
        recent.clear()
        r = self.sim.step(hour, day, actions)
        for k, v in self.override.items():
            setattr(r, k, v)
        return r


class MockCamera(FruitCamera):
    """매번 익은 열매 몇 개와 덜 익은 열매 몇 개를 돌려준다."""

    def __init__(self, ripe: int = 3, unripe: int = 5):
        self.ripe, self.unripe = ripe, unripe

    def capture_fruits(self) -> list:
        red, green = [(200, 40, 40)] * 50, [(60, 160, 60)] * 50
        fruits = [Fruit(f"cam-{i + 1}", truss=1 + i % 3, pixels=red) for i in range(self.ripe)]
        fruits += [Fruit(f"cam-{self.ripe + i + 1}", truss=4, pixels=green) for i in range(self.unripe)]
        return fruits


class MockHive(HiveCounter):
    def __init__(self, visits: float = None, seed: int = 1):
        self.visits, self.rng = visits, random.Random(seed)

    def visits_per_flower(self, open_flowers):
        return self.visits if self.visits is not None else round(self.rng.uniform(1.5, 6), 2)
