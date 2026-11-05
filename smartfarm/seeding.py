"""① 씨 뿌리기 → 파종·육묘 관리 (FR-01).

128공 플러그 트레이에 파종 후 발아율을 추적하고, 발아 환경 이탈 시 경보한다.
"""
from dataclasses import dataclass, field


@dataclass
class SeedTray:
    cells: int = 128
    sown_day: int = 0
    germinated: int = 0
    log: list = field(default_factory=list)

    GERM_TEMP = (25.0, 28.0)
    GERM_HUMIDITY = (85.0, 95.0)

    def check_environment(self, temp: float, humidity: float) -> list:
        alerts = []
        if not self.GERM_TEMP[0] <= temp <= self.GERM_TEMP[1]:
            alerts.append(f"발아 온도 이탈: {temp}℃")
        if not self.GERM_HUMIDITY[0] <= humidity <= self.GERM_HUMIDITY[1]:
            alerts.append(f"발아 습도 이탈: {humidity}%")
        return alerts

    def update(self, day: int, env_ok_ratio: float) -> int:
        """파종 후 4~8일 사이에 발아. 환경 적합 비율에 따라 발아율이 달라진다."""
        age = day - self.sown_day
        if 4 <= age <= 8:
            potential = int(self.cells * 0.95 * env_ok_ratio)
            new = max(0, min(potential - self.germinated, self.cells // 5))
            self.germinated += new
        self.log.append((day, self.germinated))
        return self.germinated

    @property
    def germination_rate(self) -> float:
        return self.germinated / self.cells
