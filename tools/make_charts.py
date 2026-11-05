"""보고서용 그림 생성: 시스템 구성도 + 시뮬레이션 결과 그래프."""
import csv
import sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

plt.rcParams["font.family"] = "Noto Sans CJK KR"
plt.rcParams["axes.unicode_minus"] = False
INK, MUTED, BLUE, ORANGE, GREEN = "#222222", "#777777", "#2F6DB5", "#E07B39", "#3E9B5A"

src = sys.argv[1] if len(sys.argv) > 1 else "docs/results/daily_report_v0.2.csv"
out = sys.argv[2] if len(sys.argv) > 2 else "docs/figures"
import os
os.makedirs(out, exist_ok=True)
rows = list(csv.DictReader(open(src, encoding="utf-8-sig")))
day = [int(r["day"]) for r in rows]


def style(ax):
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(axis="y", color="#e5e5e5", lw=0.8)
    ax.set_axisbelow(True)
    for x, lab in [(25, "정식"), (50, "개화"), (70, "수확기")]:
        ax.axvline(x, color=MUTED, lw=0.8, ls="--")
        ax.text(x + 1, ax.get_ylim()[1] * 0.97, lab, color=MUTED, fontsize=9, va="top")


# 1) 온도 목표 범위 유지율
fig, ax = plt.subplots(figsize=(8, 3.2), dpi=150)
ax.plot(day, [float(r["temp_in_range_pct"]) for r in rows], color=BLUE, lw=1.6)
ax.set_ylim(0, 105); ax.set_xlabel("재배 일수"); ax.set_ylabel("목표 범위 유지율 (%)")
ax.set_title("일별 온도 목표범위(±1℃) 유지율", loc="left", fontsize=12)
style(ax); fig.tight_layout(); fig.savefig(f"{out}/fig_temp.png"); plt.close(fig)

# 2) DLI + LED 점등 시간
fig, ax = plt.subplots(figsize=(8, 3.2), dpi=150)
ax.bar(day, [float(r["led_hours"]) for r in rows], color=ORANGE, alpha=0.8, label="LED 점등 시간 (h)")
ax2 = ax.twinx()
ax2.plot(day, [float(r["dli"]) for r in rows], color=BLUE, lw=1.6, label="DLI (mol/m²/일)")
ax.set_xlabel("재배 일수"); ax.set_ylabel("LED 점등 (h)", color=ORANGE); ax2.set_ylabel("DLI", color=BLUE)
ax2.spines[["top"]].set_visible(False); ax2.set_ylim(0, 30)
ax.set_title("일적산광량(DLI)과 LED 보광 시간", loc="left", fontsize=12)
style(ax); fig.tight_layout(); fig.savefig(f"{out}/fig_light.png"); plt.close(fig)

# 3) 누적 수분/수확
cum_p, cum_h, p, h = [], [], 0, 0
for r in rows:
    p += int(r["pollinated"] or 0); h += int(r["harvested"] or 0)
    cum_p.append(p); cum_h.append(h)
fig, ax = plt.subplots(figsize=(8, 3.2), dpi=150)
ax.plot(day, cum_p, color=GREEN, lw=1.8)
ax.plot(day, cum_h, color="#C0392B", lw=1.8)
ax.text(day[-1] + 1, cum_p[-1], f"수분(착과) {cum_p[-1]:,}", color=GREEN, va="center", fontsize=9)
ax.text(day[-1] + 1, cum_h[-1], f"수확 {cum_h[-1]:,}", color="#C0392B", va="center", fontsize=9)
ax.set_xlim(0, day[-1] + 22); ax.set_xlabel("재배 일수"); ax.set_ylabel("누적 과실 수 (개)")
ax.set_title("누적 수분(착과) 과실 수와 수확 과실 수", loc="left", fontsize=12)
style(ax); fig.tight_layout(); fig.savefig(f"{out}/fig_harvest.png"); plt.close(fig)

# 4) 시스템 구성도
fig, ax = plt.subplots(figsize=(9, 5.2), dpi=150)
ax.set_xlim(0, 100); ax.set_ylim(0, 60); ax.axis("off")


def box(x, y, w, h, text, fc="#EEF3FA", ec=BLUE, fs=9, bold=False):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.4,rounding_size=1.2",
                                fc=fc, ec=ec, lw=1.2))
    ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", fontsize=fs,
            color=INK, weight="bold" if bold else "normal")


def arrow(x1, y1, x2, y2):
    ax.annotate("", xy=(x2, y2), xytext=(x1, y1),
                arrowprops=dict(arrowstyle="->", color=MUTED, lw=1.2))


ax.text(50, 58, "방울토마토 스마트팜 시스템 구성도 (4계층)", ha="center", fontsize=12, weight="bold")
# 계층 라벨
for y, lab in [(48, "④ 서비스"), (31, "③ 제어 SW"), (14.5, "② 네트워크"), (5, "① 현장 장치")]:
    ax.text(1, y + 3, lab, fontsize=9, color=MUTED, weight="bold")
box(14, 46, 22, 7, "모바일 앱 / 대시보드", fc="#F3F3F3", ec=MUTED)
box(40, 46, 22, 7, "일일 리포트·경보", fc="#F3F3F3", ec=MUTED)
box(66, 46, 30, 7, "데이터 저장(CSV/DB)·분석", fc="#F3F3F3", ec=MUTED)
mods = ["①파종\n육묘", "②광\nLED", "③환경\n냉난방", "④양액\nEC/pH", "⑤수분\n벌·진동", "⑥수확\n숙도판정"]
for i, m in enumerate(mods):
    box(14 + i * 13.8, 31, 11.5, 9, m, fs=8.5)
box(14, 24, 82, 4, "통합 제어 루프 (10분 주기: 센서 → 판단 → 구동 → 기록)", fc="#FFF4EC", ec=ORANGE, fs=9)
box(14, 15, 82, 5, "PLC / 마이크로컨트롤러 게이트웨이  (RS-485 · Modbus · Wi-Fi/LTE)", fc="#F3F3F3", ec=MUTED)
box(14, 2, 39, 9, "센서\n온도·습도·CO2·광량(PAR)·EC·pH·카메라", fc="#EAF6EE", ec=GREEN)
box(57, 2, 39, 9, "구동기\nLED·히터·냉방·환기창·포그·양액 펌프·진동기", fc="#EAF6EE", ec=GREEN)
arrow(33, 11, 33, 15); arrow(76, 15, 76, 11)
arrow(55, 20, 55, 24); arrow(55, 40.5, 55, 46)
fig.savefig(f"{out}/fig_architecture.png", bbox_inches="tight"); plt.close(fig)
print("charts saved to", out)
