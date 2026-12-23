"""장치 계층 시험 (v3.0): 장비 없이도 드라이버 코드가 맞는지 확인한다.

- Modbus: 시험 안에 작은 Modbus TCP 서버를 띄우고, 진짜 pymodbus 클라이언트로 바이트를 주고받는다
- 릴레이·벌통: gpiozero 대신 가짜 핀을 끼운다
- 카메라: 그림으로 만든 열매 사진을 넣는다
"""
import math
import socketserver
import struct
import threading

import cv2
import numpy as np
import pytest

from smartfarm.harvest import plan_harvest
from smartfarm.hw.camera import find_fruits
from smartfarm.hw.hive import GpioHiveCounter
from smartfarm.hw.modbus_sensors import (FIELDS, ModbusSensorBus, PymodbusAdapter, SensorSpec, decode,
                                         make_client)
from smartfarm.hw.relay import GpioRelayBank
from smartfarm.sensors import is_valid


# ------------------------------------------------------------------ Modbus
def test_decode_signed_and_scale():
    assert decode([253], SensorSpec("temp", 1, 0, 0.1, True)) == 25.3
    assert decode([0xFF9C], SensorSpec("temp", 1, 0, 0.1, True)) == -10.0       # -100 × 0.1
    assert decode([0xFF9C], SensorSpec("co2", 1, 0, 1.0, False)) == 65436
    assert decode([0x0001, 0x86A0], SensorSpec("par", 1, 0, 0.01, count=2)) == 1000.0  # 100000 × 0.01


class FakeAdapter:
    def __init__(self, table, broken=()):
        self.table, self.broken, self.calls = table, set(broken), 0

    def connect(self):
        return True

    def read(self, device_id, register, count, function):
        self.calls += 1
        if device_id in self.broken:
            raise IOError("응답 없음")
        return self.table[(device_id, register)]

    def close(self):
        pass


SPECS = [SensorSpec("temp", 1, 1, 0.1, True), SensorSpec("humidity", 1, 0, 0.1), SensorSpec("co2", 2, 0),
         SensorSpec("par", 3, 0), SensorSpec("ec", 4, 0, 0.01), SensorSpec("ph", 5, 0, 0.01)]
TABLE = {(1, 1): [235], (1, 0): [712], (2, 0): [640], (3, 0): [410], (4, 0): [215], (5, 0): [612]}


def test_sensor_bus_maps_values():
    r = ModbusSensorBus(FakeAdapter(TABLE), SPECS).read()
    assert (r.temp, r.humidity, r.co2, r.par, r.ec, r.ph) == (23.5, 71.2, 640, 410, 2.15, 6.12)


def test_broken_sensor_becomes_nan_and_invalid():
    ad = FakeAdapter(TABLE, broken={5})
    bus = ModbusSensorBus(ad, SPECS, retries=2)
    r = bus.read()
    assert math.isnan(r.ph) and not is_valid("ph", r.ph)
    assert r.ec == 2.15                                   # 다른 센서는 영향 없음
    assert bus.fail_count["ph"] == 1 and ad.calls == 5 + 3  # 고장 센서는 3번 시도


def test_missing_sensor_config_rejected():
    with pytest.raises(ValueError):
        ModbusSensorBus(FakeAdapter(TABLE), SPECS[:5])


def test_adapter_falls_back_to_old_pymodbus_argument():
    class OldClient:                   # pymodbus 3.9 이하: slave= 인자
        def read_holding_registers(self, address, count=1, slave=1):
            return type("R", (), {"isError": lambda s: False, "registers": [slave, address]})()
    assert PymodbusAdapter(OldClient()).read(7, 3, 1, "holding") == [7, 3]


class TinyModbusTcp(socketserver.BaseRequestHandler):
    """시험용 Modbus TCP 서버: 기능 03(holding)/04(input)만 처리. 없는 장치면 예외 응답 0x0B."""
    registers = {}

    def handle(self):
        while True:
            head = self.request.recv(7)
            if len(head) < 7:
                return
            tid, _, length, unit = struct.unpack(">HHHB", head)
            pdu = self.request.recv(length - 1)
            fn, addr, count = struct.unpack(">BHH", pdu[:5])
            values = [self.registers.get((unit, addr + i)) for i in range(count)]
            if fn not in (3, 4) or None in values:
                body = struct.pack(">BB", fn | 0x80, 0x0B)
            else:
                body = struct.pack(">BB", fn, 2 * count) + b"".join(struct.pack(">H", v) for v in values)
            self.request.sendall(struct.pack(">HHHB", tid, 0, len(body) + 1, unit) + body)


@pytest.fixture
def modbus_server():
    TinyModbusTcp.registers = {(u, a): v[0] for (u, a), v in TABLE.items()}
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), TinyModbusTcp)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv.server_address[1]
    srv.shutdown()
    srv.server_close()


def test_real_pymodbus_over_tcp(modbus_server):
    pytest.importorskip("pymodbus")
    bus = ModbusSensorBus(make_client("tcp", host="127.0.0.1", port=modbus_server, timeout=1), SPECS, retries=0)
    r = bus.read()
    assert (r.temp, r.humidity, r.ec, r.ph) == (23.5, 71.2, 2.15, 6.12)
    del TinyModbusTcp.registers[(5, 0)]                   # pH 센서가 응답을 멈춤
    assert math.isnan(bus.read().ph)
    bus.close()


# ------------------------------------------------------------------ 릴레이·벌통
class FakePin:
    def __init__(self, pin, active_high=False):
        self.pin, self.active_high, self.value, self.closed = pin, active_high, 0, False
        self.when_activated = None

    def on(self):
        self.value = 1

    def off(self):
        self.value = 0

    def close(self):
        self.closed = True


def test_relay_bank_switches_and_closes_safely():
    made = {}
    bank = GpioRelayBank({"heater": 5, "vent": 13}, active_high=False,
                         device_factory=lambda p, ah: made.setdefault(p, FakePin(p, ah)))
    assert made[5].active_high is False                   # LOW에서 켜지는 모듈 설정이 전달됨
    bank.apply({"heater": True, "vent": False, "unknown": True})
    assert bank.states() == {"heater": True, "vent": False}
    bank.close()
    assert bank.states() == {"heater": False, "vent": False} and made[5].closed


def test_relay_bank_rejects_duplicate_pins():
    with pytest.raises(ValueError):
        GpioRelayBank({"heater": 5, "cooler": 5}, device_factory=lambda p, ah: FakePin(p))


def test_hive_counter():
    pin = FakePin(17)
    hive = GpioHiveCounter(17, visits_per_trip=10, device_factory=lambda p: pin)
    for _ in range(60):
        pin.when_activated()                              # 벌 60번 출입
    assert hive.visits_per_flower(200) == 3.0             # 60 × 10 ÷ 200
    hive.reset()
    assert hive.visits_per_flower(200) == 0.0


# ------------------------------------------------------------------ 카메라
def synthetic_plant_photo():
    img = np.full((480, 640, 3), (40, 110, 40), np.uint8)            # 초록 잎 배경 (BGR)
    cv2.circle(img, (200, 400), 30, (30, 30, 220), -1)               # 아래쪽: 빨간(완숙) 열매
    cv2.circle(img, (420, 150), 30, (0, 140, 250), -1)               # 위쪽: 주황(착색기) 열매
    cv2.circle(img, (320, 260), 30, (60, 180, 90), -1)               # 초록 열매 (잎과 비슷)
    cv2.circle(img, (560, 60), 4, (30, 30, 220), -1)                 # 너무 작은 점 (잡음)
    return img


def test_find_fruits_detects_and_grades():
    fruits = find_fruits(synthetic_plant_photo(), min_area=300, truss_bands=6)
    assert len(fruits) == 2                                          # 초록 열매·잡음은 제외
    ripe = plan_harvest(fruits)
    assert len(ripe) == 1 and ripe[0].truss == 1                     # 아래쪽 빨간 열매만 수확
    orange = [f for f in fruits if f.truss > 1][0]
    assert orange.stage != "완숙(수확)"                                 # 주황 열매는 아직 따지 않음


def test_find_fruits_empty_photo():
    assert find_fruits(np.full((100, 100, 3), (40, 110, 40), np.uint8)) == []


def test_fields_cover_reading():
    assert set(FIELDS) == {"temp", "humidity", "co2", "par", "ec", "ph"}
