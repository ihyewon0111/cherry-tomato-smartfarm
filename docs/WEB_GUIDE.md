# 관제 웹(v2.0) 실행 안내

관리자 사이트(Django Admin), 실시간 관제 화면, GA4 방문 분석으로 이루어진 웹이다.
제어 프로그램이 기록하는 스마트팜 DB(13개 표)를 그대로 읽고, 목표값과 경보 확인 여부만 고친다.

## 구성

| 구성 | 하는 일 | 파일 |
|---|---|---|
| 관리자 사이트 | 생육 단계 목표값 수정(다음 제어부터 반영), 경보 확인 처리, 모든 기록 조회(기록 표는 보기만) | `web/monitor/admin.py` |
| 관제 화면 | 현재 센서 값과 목표 비교, 장치 상태, 6·24·72시간 추이 그래프, 경보, 최근 7일 요약. 5초마다 갱신 | `web/monitor/views.py`, `templates/`, `static/` |
| GA4 | 화면 방문, 그래프 기간 변경(`range_change`), 경보 확인(`alert_ack`), 관리자 이동(`open_admin`) | `dashboard.html`, `dashboard.js` |
| 실시간 실행기 | 장비 없이 제어 서비스를 돌려 10분 주기를 몇 초마다 실행 | `web/live.py` |
| DB 연결 | 스마트팜 DB는 `farm`, 웹 계정·세션은 `default`로 나눔 | `web/farmweb/routers.py` |

## 처음 실행 (장비 없이 시연)

```bash
pip install -r requirements-web.txt
python web/manage.py migrate                       # 웹 계정·세션용 DB 만들기 (web/web.sqlite3)
python web/manage.py createsuperuser               # 관리자 계정 만들기

# 터미널 1: 실시간 실행기 — 100일치를 빠르게 채운 뒤 10분 주기를 3초마다 실행
python web/live.py --warmup-days 100 --speed 3

# 터미널 2: 웹 서버
python web/manage.py runserver
```

브라우저에서 http://127.0.0.1:8000 을 열고 관리자 계정으로 로그인한다.
관리자 사이트는 http://127.0.0.1:8000/admin/ 이다.

## 실제 온실에서

제어 서비스(`smartfarm/service.py`)가 기록하는 DB를 `FARM_DB`로 지정하면 실제 센서 값이 나온다.

```bash
FARM_DB=output/farm.db python web/manage.py runserver 0.0.0.0:8000
```

| 환경변수 | 뜻 | 기본값 |
|---|---|---|
| `FARM_DB` | 스마트팜 DB 경로 | `output/farm.db` |
| `WEB_DB` | 웹 계정·세션 DB 경로 | `web/web.sqlite3` |
| `GA4_MEASUREMENT_ID` | GA4 측정 ID (예: `G-XXXXXXXXXX`). 비우면 분석 코드를 넣지 않음 | 없음 |
| `DJANGO_SECRET_KEY` | 운영 시 반드시 바꿀 비밀 키 | 개발용 값 |
| `DJANGO_DEBUG` | `0`이면 운영 모드 | `1` |
| `DJANGO_ALLOWED_HOSTS` | 접속을 허용할 주소(쉼표로 구분) | `localhost,127.0.0.1` |

온실 밖에서 접속하게 열 때는 `DJANGO_DEBUG=0`, 강한 비밀번호, HTTPS를 갖춘다.

## 그래프 라이브러리

Chart.js 4.4.1(MIT 라이선스)을 `web/monitor/static/monitor/vendor/`에 함께 넣어 두었다.
농장 내부망처럼 인터넷이 안 되는 곳에서도 그래프가 나온다.

## 시험

```bash
python -m pytest -q tests/test_web.py      # 관제 웹 시험 7개
```
