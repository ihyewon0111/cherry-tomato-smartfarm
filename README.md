# 방울토마토 스마트팜 제어 시스템 (Cherry Tomato Smart Farm)

손으로 하던 6단계 농사 작업(파종 → 광 → 온도 → 영양액 → 수분 → 수확)을
센서·제어기·소프트웨어로 대체하는 스마트팜 제어 시스템의 프로토타입입니다.

## 손농사 → 스마트팜 대응표

| 손농사 단계 | 스마트팜 모듈 | 파일 |
|---|---|---|
| 1. 씨 뿌리기 | 파종·육묘 관리 (트레이 발아 환경) | `smartfarm/seeding.py` |
| 2. 햇빛 비추기 | LED 보광 제어 (DLI 목표) | `smartfarm/controllers/light.py` |
| 3. 온도 유지 | 온습도·CO₂ 제어 (냉난방·환기) | `smartfarm/controllers/climate.py` |
| 4. 영양액 공급 | 양액 EC/pH 제어 + 관수 | `smartfarm/controllers/nutrient.py` |
| 5. 벌 수정 | 수분(꽃가루받이) 관리 (뒤영벌 + 진동수분기) | `smartfarm/controllers/pollination.py` |
| 6. 손 수확 | 색상 기반 숙도 판정 + 수확 로봇 작업 지시 | `smartfarm/harvest.py` |

## 실행 방법

```bash
python -m smartfarm.main --days 120 --db output/smartfarm.db   # 120일 시뮬레이션 + DB 저장
python -m pytest -q                     # 단위 테스트
```

## 폴더 구조

```
cherry-tomato-smartfarm/
├── smartfarm/            # 소스 코드
│   ├── config.py         # 생육 단계별 목표값
│   ├── sensors.py        # 센서 시뮬레이터
│   ├── seeding.py
│   ├── harvest.py
│   ├── db.py             # SQLite 저장 계층 (13개 테이블)
│   ├── controllers/      # 광·환경·양액·수분 제어기
│   └── main.py           # 통합 제어 루프
├── tests/                # 단위 테스트
├── docs/                 # 요구사항·설계 문서
│   ├── db/               # schema.sql, queries.sql, 질의 결과
│   ├── diagrams/         # 시퀀스 다이어그램·ERD 원본(Mermaid)
│   ├── figures/          # 보고서용 그림(PNG)
│   └── results/          # 시뮬레이션·테스트 로그
└── prompts/              # 생성형 AI 프롬프트 이력
```

## GitHub에 올리기

```bash
git remote add origin https://github.com/<아이디>/cherry-tomato-smartfarm.git
git branch -M main
git push -u origin main
git push origin --tags      # v1.0, v1.1, v1.2
```

