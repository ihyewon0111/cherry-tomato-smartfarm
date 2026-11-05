"""④ 영양액 공급 → 양액 EC/pH 제어 + 관수 스케줄 (FR-04)."""


class NutrientController:
    def __init__(self, irrigations_per_day: int = 8):
        self.irrigations_per_day = irrigations_per_day

    def decide(self, ec: float, ph: float, stage) -> dict:
        ec_lo, ec_hi = stage.ec
        ph_lo, ph_hi = stage.ph
        return {
            "dose_a_b": 1 if ec < ec_lo else 0,   # A/B 원액 투입
            "dilute": 1 if ec > ec_hi else 0,     # 원수 희석
            "dose_acid": 1 if ph > ph_hi else 0,  # 산 투입(pH↓)
            "dose_base": 1 if ph < ph_lo else 0,  # 알칼리 투입(pH↑)
        }

    def irrigate_now(self, hour: float, minute: int) -> bool:
        """주간(07~19시)에 균등 간격으로 관수."""
        if not 7 <= hour < 19 or minute != 0:
            return False
        step = max(1, 12 // self.irrigations_per_day)
        return int(hour - 7) % step == 0
