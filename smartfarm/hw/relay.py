"""GPIO 릴레이 보드 드라이버.

라즈베리파이 GPIO 핀 하나가 릴레이 한 칸을 켜고 끈다. 릴레이가 실제 장치(난방기 접촉기, 펌프, 밸브,
LED 전원, 환기창 모터 제어기)의 전원을 붙였다 뗀다.
- 많이 파는 릴레이 모듈은 신호가 LOW일 때 켜진다 → config에서 active_high = false
- 전원이 나가거나 프로그램이 죽으면 릴레이가 '꺼짐'이 되도록 a접점(NO)에 연결한다
"""
import logging

from .base import ActuatorBank

log = logging.getLogger(__name__)


def gpiozero_factory(pin: int, active_high: bool):
    from gpiozero import OutputDevice          # 라즈베리파이에서만 import
    return OutputDevice(pin, active_high=active_high, initial_value=False)


class GpioRelayBank(ActuatorBank):
    def __init__(self, pins: dict, active_high: bool = False, device_factory=gpiozero_factory):
        self.names = tuple(pins)
        self.pins = dict(pins)
        if len(set(pins.values())) != len(pins):
            raise ValueError("같은 GPIO 핀을 두 장치에 배정했습니다.")
        self.devices = {name: device_factory(pin, active_high) for name, pin in pins.items()}

    def set(self, name: str, on: bool):
        dev = self.devices.get(name)
        if dev is None:
            log.warning("설정에 없는 장치: %s", name)
            return
        dev.on() if on else dev.off()

    def get(self, name: str) -> bool:
        return bool(self.devices[name].value)

    def close(self):
        self.all_off()
        for dev in self.devices.values():
            dev.close()
