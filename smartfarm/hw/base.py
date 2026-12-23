"""장치 인터페이스. 실제 장치와 가짜(mock) 장치가 같은 약속을 지키므로 제어 서비스는 둘을 구분하지 않는다."""
from abc import ABC, abstractmethod

from smartfarm.sensors import Reading


class SensorBus(ABC):
    """센서 6종(온도·습도·CO₂·PAR·EC·pH)을 한 번에 읽는다. 읽기 실패한 값은 NaN으로 돌려준다."""

    @abstractmethod
    def read(self) -> Reading: ...

    def close(self):
        pass


class ActuatorBank(ABC):
    """릴레이로 연결된 장치를 켜고 끈다."""

    names: tuple = ()

    @abstractmethod
    def set(self, name: str, on: bool): ...

    @abstractmethod
    def get(self, name: str) -> bool: ...

    def apply(self, states: dict):
        for name, on in states.items():
            if name in self.names:
                self.set(name, bool(on))

    def states(self) -> dict:
        return {n: self.get(n) for n in self.names}

    def all_off(self):
        for n in self.names:
            self.set(n, False)

    def close(self):
        self.all_off()


class FruitCamera(ABC):
    """열매 사진을 찍어 harvest.Fruit 목록으로 돌려준다."""

    @abstractmethod
    def capture_fruits(self) -> list: ...


class HiveCounter(ABC):
    """벌통 출입 횟수로 '꽃 하나당 벌 방문 수'를 추정한다."""

    @abstractmethod
    def visits_per_flower(self, open_flowers: int) -> float: ...

    def reset(self):
        pass
