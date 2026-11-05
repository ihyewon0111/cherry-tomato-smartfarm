"""⑥ 손 수확 → 숙도 판정 + 수확 작업 지시 (FR-06).

카메라 영상의 과실 영역 픽셀(RGB)에서 적색 비율을 계산하여 숙도를 판정한다.
실제 시스템에서는 객체 검출 모델(예: YOLO)로 과실 영역을 찾고, 이 함수로 숙도를 분류한다.
"""
from dataclasses import dataclass
from smartfarm.config import RIPE_RED_RATIO


def is_red(r: int, g: int, b: int) -> bool:
    return r > 150 and r > g * 1.4 and r > b * 1.4


def red_ratio(pixels: list) -> float:
    if not pixels:
        return 0.0
    return sum(1 for p in pixels if is_red(*p)) / len(pixels)


def ripeness_stage(ratio: float) -> str:
    """USDA 토마토 숙도 6단계를 4단계로 단순화."""
    if ratio >= RIPE_RED_RATIO:
        return "완숙(수확)"
    if ratio >= 0.5:
        return "착색기"
    if ratio >= 0.1:
        return "변색기"
    return "녹숙기"


@dataclass
class Fruit:
    fruit_id: str
    truss: int           # 화방 번호
    pixels: list

    @property
    def stage(self) -> str:
        return ripeness_stage(red_ratio(self.pixels))


def plan_harvest(fruits: list) -> list:
    """완숙 과실만 골라 화방 순서(아래→위)로 정렬한 수확 목록 반환."""
    ripe = [f for f in fruits if f.stage == "완숙(수확)"]
    return sorted(ripe, key=lambda f: (f.truss, f.fruit_id))
