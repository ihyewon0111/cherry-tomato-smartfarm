"""⑤ 벌의 수정 → 수분(꽃가루받이) 관리 (FR-05).

토마토는 자가수분 작물이지만 꽃가루가 꽃밥 안에 갇혀 있어 진동이 필요하다.
시설재배에서는 뒤영벌(bumblebee)의 '진동 채집(buzz pollination)'을 활용하고,
벌 활동이 부족한 조건(고온·저조도·벌통 노후)에서는 진동수분기로 보조한다.
"""
from smartfarm.config import POLLINATION_MIN_BEE_VISITS


class PollinationManager:
    BEE_ACTIVE_TEMP = (15.0, 30.0)  # 뒤영벌 활동 적정 온도

    def __init__(self):
        self.open_flowers = 0
        self.pollinated = 0
        self.vibration_runs = 0

    def bee_activity_ok(self, temp: float, par: float) -> bool:
        lo, hi = self.BEE_ACTIVE_TEMP
        return lo <= temp <= hi and par > 100

    def daily_update(self, new_flowers: int, avg_bee_visits: float, avg_temp: float,
                     avg_par: float) -> dict:
        """하루 단위로 개화 수·벌 방문 수를 받아 수분 결과와 조치를 반환."""
        self.open_flowers += new_flowers
        bees_ok = self.bee_activity_ok(avg_temp, avg_par)
        need_vibration = (not bees_ok) or avg_bee_visits < POLLINATION_MIN_BEE_VISITS
        if need_vibration and self.open_flowers > 0:
            self.vibration_runs += 1
        rate = 0.95 if not need_vibration else 0.85  # 진동 보조 시에도 85% 수분
        done = int(self.open_flowers * rate)
        self.pollinated += done
        self.open_flowers -= done
        return {"pollinated_today": done, "vibration": need_vibration,
                "alert": "벌통 교체/보충 필요" if avg_bee_visits < 1 else None}
