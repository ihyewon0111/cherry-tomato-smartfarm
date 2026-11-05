"""② 햇빛 비추기 → LED 보광 제어 (FR-02).

자연광으로 누적된 일적산광량(DLI)이 목표에 못 미칠 것으로 예상되면
남은 광주기 시간 동안 LED를 켜서 부족분을 보충한다.
"""
LED_PPFD = 250.0  # LED 점등 시 추가 광량 µmol/m²/s


def ppfd_to_mol(ppfd: float, minutes: float) -> float:
    """µmol/m²/s × 시간 → mol/m²."""
    return ppfd * minutes * 60 / 1_000_000


class LightController:
    def __init__(self):
        self.dli_today = 0.0

    def reset_day(self):
        self.dli_today = 0.0

    def decide(self, par: float, hour: float, target_dli: float, photoperiod: int,
               interval_min: float = 10) -> bool:
        """LED 점등 여부 반환. 광주기(06시~06+photoperiod시) 밖이면 소등."""
        in_period = 6 <= hour < 6 + photoperiod
        remaining_h = max(0.0, 6 + photoperiod - hour)
        deficit = target_dli - self.dli_today
        # 남은 시간에 LED만으로 채울 수 있는 양보다 부족분이 크거나 같으면 점등
        need_led = in_period and deficit > 0 and par < 400 and (
            deficit >= ppfd_to_mol(LED_PPFD, remaining_h * 60) * 0.5 or par < 150
        )
        self.dli_today += ppfd_to_mol(par + (LED_PPFD if need_led else 0), interval_min)
        return need_led
