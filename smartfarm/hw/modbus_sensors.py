"""RS-485 Modbus 센서 드라이버.

온실용 센서(온습도, CO₂, 광량자, EC, pH)는 대부분 RS-485 Modbus RTU로 값을 내보낸다.
센서마다 '장치 번호(device id)', '레지스터 주소', '배율'이 다르므로 코드에 박지 않고
config/farm.toml에서 읽는다. (값은 반드시 구매한 센서의 데이터시트로 확인)

- 시리얼(RTU): 라즈베리파이 USB-RS485 변환기 → /dev/ttyUSB0
- TCP: RS-485↔이더넷 게이트웨이를 쓸 때
"""
import logging
import math
from dataclasses import dataclass

from smartfarm.sensors import Reading

from .base import SensorBus

log = logging.getLogger(__name__)
FIELDS = ("temp", "humidity", "co2", "par", "ec", "ph")


@dataclass(frozen=True)
class SensorSpec:
    name: str                # temp / humidity / co2 / par / ec / ph
    device_id: int           # Modbus 장치 번호(슬레이브 주소)
    register: int            # 값이 들어 있는 레지스터 주소
    scale: float = 1.0       # 원시값 × scale = 실제 값 (예: 0.1 → 253 = 25.3℃)
    signed: bool = False     # 음수가 나올 수 있는 값(온도)은 True
    function: str = "holding"  # holding(03) 또는 input(04)
    count: int = 1           # 32비트 값이면 2


def decode(registers: list, spec: SensorSpec) -> float:
    """레지스터(16비트 정수) → 실제 값."""
    if spec.count == 1:
        raw = registers[0]
        if spec.signed and raw >= 0x8000:
            raw -= 0x10000
    else:  # 상위 워드 먼저(big-endian) 32비트
        raw = (registers[0] << 16) | registers[1]
        if spec.signed and raw >= 0x80000000:
            raw -= 0x100000000
    return round(raw * spec.scale, 4)


class PymodbusAdapter:
    """pymodbus 버전 차이(device_id / slave 인자 이름)를 감싼다."""

    def __init__(self, client):
        self.client = client

    def connect(self) -> bool:
        return bool(self.client.connect())

    def read(self, device_id: int, register: int, count: int, function: str) -> list:
        fn = (self.client.read_input_registers if function == "input"
              else self.client.read_holding_registers)
        try:
            res = fn(register, count=count, device_id=device_id)
        except TypeError:                      # pymodbus 3.9 이하
            res = fn(register, count=count, slave=device_id)
        if res.isError():
            raise IOError(f"Modbus 오류 응답: {res}")
        return list(res.registers)

    def close(self):
        self.client.close()


def make_client(transport: str, **kw):
    """config의 [modbus] 설정으로 pymodbus 클라이언트를 만든다 (실제 장비에서만 import)."""
    from pymodbus.client import ModbusSerialClient, ModbusTcpClient
    if transport == "tcp":
        return PymodbusAdapter(ModbusTcpClient(kw["host"], port=kw.get("port", 502),
                                               timeout=kw.get("timeout", 1.0)))
    return PymodbusAdapter(ModbusSerialClient(kw["port"], baudrate=kw.get("baudrate", 9600),
                                              parity=kw.get("parity", "N"), stopbits=kw.get("stopbits", 1),
                                              timeout=kw.get("timeout", 1.0)))


class ModbusSensorBus(SensorBus):
    def __init__(self, adapter, specs: list, retries: int = 2):
        missing = set(FIELDS) - {s.name for s in specs}
        if missing:
            raise ValueError(f"센서 설정이 빠졌습니다: {sorted(missing)}")
        self.adapter, self.specs, self.retries = adapter, specs, retries
        self.fail_count = {s.name: 0 for s in specs}   # 연속 실패 횟수 (경보용)
        self.adapter.connect()

    def read_one(self, spec: SensorSpec) -> float:
        for attempt in range(self.retries + 1):
            try:
                regs = self.adapter.read(spec.device_id, spec.register, spec.count, spec.function)
                self.fail_count[spec.name] = 0
                return decode(regs, spec)
            except Exception as e:          # 통신 끊김, 응답 없음, 오류 응답
                log.warning("%s 센서 읽기 실패(%d/%d): %s", spec.name, attempt + 1, self.retries + 1, e)
        self.fail_count[spec.name] += 1
        return math.nan                     # NaN은 is_valid()에서 '센서 이상'으로 걸러진다

    def read(self) -> Reading:
        return Reading(**{s.name: self.read_one(s) for s in self.specs if s.name in FIELDS})

    def close(self):
        self.adapter.close()
