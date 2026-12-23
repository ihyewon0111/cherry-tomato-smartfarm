"""안전장치 (v3.0) — 제어기가 내린 판단을 실제 장치에 보내기 전에 마지막으로 거르는 곳.

시뮬레이션에서는 잘못 켜도 숫자만 틀리지만, 실제 온실에서는 장비가 망가지거나 작물이 죽는다.
그래서 판단(controllers)과 실행(relay) 사이에 이 단계를 둔다. 순서가 곧 우선순위다.

1. 최소 유지 시간  : 켠 장치는 최소 N분 켜 두고, 끈 장치는 최소 N분 쉬게 한다 (채터링 방지, 이슈 #2)
2. 센서 고장 대응  : 고장 난 센서에 기대는 장치는 안전 상태(꺼짐)로 둔다
3. 동시 동작 금지  : 난방기와 냉방기처럼 함께 켜지면 안 되는 쌍은 둘 다 끈다
4. 펄스 장치       : 양액 펌프·관수·진동수분기는 '계속 켜기' 대신 정해진 초만 돌리고, 하루 횟수 한도를 둔다
5. 비상 정지       : 비상 정지 신호가 있으면 모든 장치를 끈다 (가장 먼저 확인)
"""
from dataclasses import dataclass, field
from datetime import datetime, timedelta


@dataclass
class Decision:
    states: dict                                   # 계속 켜 두는 장치의 켬/끔
    pulses: dict = field(default_factory=dict)     # 이번에 돌릴 펄스 장치 → 초
    notes: list = field(default_factory=list)      # 판단을 바꾼 이유 (DB 기록·로그용)
    alerts: list = field(default_factory=list)     # 사람이 알아야 할 일


class SafetyGuard:
    def __init__(self, interlocks=(), min_on_minutes=None, min_off_minutes=None,
                 pulse_seconds=None, max_pulses_per_day=None, depends=None):
        self.interlocks = [tuple(p) for p in interlocks]
        self.min_on = dict(min_on_minutes or {})
        self.min_off = dict(min_off_minutes or {})
        self.pulse_seconds = dict(pulse_seconds or {})
        self.max_pulses = dict(max_pulses_per_day or {})
        self.depends = {k: tuple(v) for k, v in (depends or {}).items()}
        self.last_change = {}                       # 장치 → 마지막으로 켬/끔이 바뀐 시각
        self.pulse_count, self.pulse_day = {}, None
        self.limit_warned = set()

    @classmethod
    def from_config(cls, cfg: dict) -> "SafetyGuard":
        return cls(cfg.get("interlocks", ()), cfg.get("min_on_minutes"), cfg.get("min_off_minutes"),
                   cfg.get("pulse_seconds"), cfg.get("max_pulses_per_day"), cfg.get("depends"))

    def _held(self, name, now, want, current) -> bool:
        """바꾸고 싶어도 최소 유지 시간이 안 지났으면 True."""
        since = self.last_change.get(name)
        if since is None or want == current:
            return False
        need = self.min_on.get(name, 0) if current else self.min_off.get(name, 0)
        return now - since < timedelta(minutes=need)

    def filter(self, now: datetime, requested: dict, current: dict, faults=(), estop=False) -> Decision:
        if self.pulse_day != now.date():
            self.pulse_day, self.pulse_count, self.limit_warned = now.date(), {}, set()

        # 5. 비상 정지
        if estop:
            states = {n: False for n in current}
            self._record(now, states, current)
            return Decision(states, notes=["비상 정지: 모든 장치 정지"])

        notes, alerts = [], []
        want = {n: bool(requested.get(n, False)) for n in current if n not in self.pulse_seconds}

        # 1. 최소 유지 시간
        for n in want:
            if self._held(n, now, want[n], current[n]):
                notes.append(f"{n}: 최소 {'가동' if current[n] else '정지'} 시간 유지")
                want[n] = current[n]

        # 2. 센서 고장 → 기대는 장치를 안전 상태로
        blocked = set()
        for sensor in faults:
            for n in self.depends.get(sensor, ()):
                blocked.add(n)
                if want.get(n):
                    notes.append(f"{n}: {sensor} 센서 이상으로 정지")
                    want[n] = False

        # 3. 동시 동작 금지 (계속 켜는 장치끼리)
        for a, b in self.interlocks:
            if want.get(a) and want.get(b):
                notes.append(f"{a}·{b} 동시 동작 금지: 둘 다 정지")
                want[a] = want[b] = False

        # 4. 펄스 장치
        pulses = {}
        for n, sec in self.pulse_seconds.items():
            if not requested.get(n) or n in blocked:
                continue
            partner = [b if a == n else a for a, b in self.interlocks if n in (a, b)]
            if any(p in pulses or want.get(p) or (p in self.pulse_seconds and requested.get(p)) for p in partner):
                notes.append(f"{n}: 짝 장치와 동시 요청 — 동시 동작 금지로 건너뜀")
                continue
            used = self.pulse_count.get(n, 0)
            limit = self.max_pulses.get(n)
            if limit is not None and used >= limit:
                if n not in self.limit_warned:
                    alerts.append(f"{n} 하루 한도({limit}회) 초과 — 센서 보정·약액 통 확인 필요")
                    self.limit_warned.add(n)
                continue
            pulses[n] = sec
            self.pulse_count[n] = used + 1

        self._record(now, want, current)
        return Decision(want, pulses, notes, alerts)

    def _record(self, now, states, current):
        for n, on in states.items():
            if on != current.get(n):
                self.last_change[n] = now
