"""② 햇빛 비추기 → LED 보광 제어 (FR-02).

v0.2 (이슈 #1 수정): 어제의 자연광 DLI로 오늘 남은 자연광을 예측하여,
'현재 누적 + 남은 자연광 예측'이 목표에 못 미칠 때만 LED를 켠다.
→ 맑은 날 아침의 불필요한 점등을 없애 전력 사용을 줄인다.
"""
LED_PPFD = 250.0      # LED 점등 시 추가 광량 µmol/m²/s
SUN_START, SUN_END = 6.0, 19.0


def ppfd_to_mol(ppfd: float, minutes: float) -> float:
    """µmol/m²/s × 시간 → mol/m²."""
    return ppfd * minutes * 60 / 1_000_000


class LightController:
    def __init__(self):
        self.dli_today = 0.0
        self.natural_today = 0.0
        self.natural_dli_yesterday = 0.0   # 첫날은 예측값 없음 → 보수적으로 점등

    def reset_day(self):
        if self.natural_today > 0:
            self.natural_dli_yesterday = self.natural_today
        self.dli_today = 0.0
        self.natural_today = 0.0

    def expected_natural_remaining(self, hour: float) -> float:
        frac = max(0.0, min(1.0, (SUN_END - hour) / (SUN_END - SUN_START)))
        return self.natural_dli_yesterday * frac * 0.8   # 20% 안전 여유(흐림 대비)

    def decide(self, par: float, hour: float, target_dli: float, photoperiod: int,
               interval_min: float = 10) -> bool:
        in_period = 6 <= hour < 6 + photoperiod
        forecast = self.dli_today + self.expected_natural_remaining(hour)
        need_led = in_period and par < 400 and forecast < target_dli
        self.natural_today += ppfd_to_mol(par, interval_min)
        self.dli_today += ppfd_to_mol(par + (LED_PPFD if need_led else 0), interval_min)
        return need_led
