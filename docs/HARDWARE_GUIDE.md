# 실제 장비 구현 안내 (v3.0)

시뮬레이터 대신 실제 센서·릴레이·카메라로 온실을 제어하는 코드입니다. 제어 판단(`smartfarm/controllers/`)은 그대로 쓰고, 그 아래에 장치 계층과 안전장치를 새로 붙였습니다.

| 파일 | 역할 |
|---|---|
| `smartfarm/hw/modbus_sensors.py` | RS-485 Modbus 센서 6종 읽기 (RTU/TCP, 재시도, 실패 시 NaN) |
| `smartfarm/hw/relay.py` | GPIO 릴레이로 장치 13종 켜고 끄기 |
| `smartfarm/hw/camera.py` | 사진에서 열매를 찾고 색상(Hue)으로 익은 정도 판정 |
| `smartfarm/hw/hive.py` | 벌통 입구 적외선 계수기 |
| `smartfarm/hw/mock.py` | 장비 없이 시험·시연용 가짜 장치 |
| `smartfarm/safety.py` | 동시 동작 금지, 최소 유지 시간, 펄스·하루 한도, 센서 고장 대응, 비상 정지 |
| `smartfarm/service.py` | 벽시계 10분 주기 제어 서비스, 하루 작업, systemd 감시 |
| `config/farm.example.toml` | 현장 배선·센서 주소·안전 한도 설정 |
| `deploy/smartfarm.service` | 라즈베리파이 자동 실행(systemd) |

## 장비 없이 돌려 보기

```bash
pip install -r requirements-hw.txt
cp config/farm.example.toml config/farm.toml
python -m smartfarm.service --config config/farm.toml --dry-run --days 3 --db output/dry.db
python -m pytest -q          # 50개
```

## 라즈베리파이에 설치

```bash
sudo useradd -r -m -d /opt/cherry-tomato-smartfarm smartfarm
sudo usermod -aG gpio,dialout,video smartfarm
sudo -u smartfarm git clone https://github.com/ihyewon0111/cherry-tomato-smartfarm.git /opt/cherry-tomato-smartfarm
cd /opt/cherry-tomato-smartfarm
sudo apt install -y python3-venv python3-picamera2
sudo -u smartfarm python3 -m venv --system-site-packages .venv
sudo -u smartfarm .venv/bin/pip install -r requirements-hw.txt
sudo -u smartfarm cp config/farm.example.toml config/farm.toml     # 센서 주소·핀 번호 수정
sudo cp deploy/smartfarm.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now smartfarm
journalctl -u smartfarm -f          # 실행 기록 보기
```

비상 정지: `sudo touch /run/smartfarm/estop` (해제: 파일 삭제). 현장에서는 비상 정지 버튼이 이 파일을 만들게 하거나, 버튼이 릴레이 보드 전원을 직접 끊게 배선합니다.

## 시운전 순서

1. 릴레이 출력선을 장치에서 분리한 채 dry-run과 실제 모드를 각각 하루 돌려 기록을 확인
2. 센서만 연결: 실제 값과 휴대용 측정기 값을 비교해 배율·주소 보정
3. 장치를 하나씩 연결하며 켜짐/꺼짐 확인 (난방기·냉방기 동시 동작 금지 확인)
4. 센서 선을 뽑아 '센서 이상' 경보와 안전 상태 전환 확인, 비상 정지 확인
5. 하루 무인 운전 후 기록 검토 → 본 운전
