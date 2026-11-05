"""방울토마토 생육 단계별 환경 목표값 (설정 파일).

수치는 시설 방울토마토 재배에서 일반적으로 쓰이는 범위를 프로토타입용으로 단순화한 값이다.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class StageTarget:
    name: str
    day_temp: tuple      # 주간 온도 범위 (℃)
    night_temp: tuple    # 야간 온도 범위 (℃)
    humidity: tuple      # 상대습도 범위 (%)
    ec: tuple            # 양액 EC (dS/m)
    ph: tuple            # 양액 pH
    dli_target: float    # 일적산광량 목표 (mol/m²/day)
    photoperiod: int     # 최대 광주기 (시간)


# 재배 일수 기준 생육 단계
STAGES = [
    (0, StageTarget("발아·육묘", (25, 28), (20, 22), (85, 95), (1.0, 1.5), (5.8, 6.2), 12, 16)),
    (25, StageTarget("정식·영양생장", (22, 26), (16, 18), (65, 80), (2.0, 2.5), (5.5, 6.5), 18, 16)),
    (50, StageTarget("개화·착과", (22, 25), (15, 18), (60, 75), (2.5, 3.0), (5.5, 6.5), 22, 16)),
    (70, StageTarget("과실 비대·수확", (21, 25), (15, 17), (60, 75), (2.5, 3.0), (5.5, 6.5), 22, 16)),
]

CONTROL_INTERVAL_MIN = 10        # NFR-01
DAY_START_HOUR = 6
DAY_END_HOUR = 20
RIPE_RED_RATIO = 0.80            # 적색 비율 80% 이상이면 수확 (FR-06)
POLLINATION_MIN_BEE_VISITS = 3   # 꽃당 최소 방문 수 (FR-05)


def stage_for_day(day: int) -> StageTarget:
    """재배 일수에 해당하는 생육 단계 목표값 반환."""
    current = STAGES[0][1]
    for start, target in STAGES:
        if day >= start:
            current = target
    return current
