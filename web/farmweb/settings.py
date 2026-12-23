"""관제 웹(v2.0) 설정.

DB는 두 개를 쓴다.
- default : 웹 자체 정보(관리자 계정, 로그인 세션). web/web.sqlite3 (환경변수 WEB_DB로 바꿀 수 있음)
- farm    : 제어 프로그램이 기록하는 스마트팜 DB(13개 테이블). 환경변수 FARM_DB로 경로 지정
"""
import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent          # web/
REPO_DIR = BASE_DIR.parent                                  # 저장소 최상위
if str(REPO_DIR) not in sys.path:                           # smartfarm.config(생육 단계 목표값)를 함께 쓰기 위함
    sys.path.insert(0, str(REPO_DIR))

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-only-change-me")
DEBUG = os.environ.get("DJANGO_DEBUG", "1") == "1"
ALLOWED_HOSTS = os.environ.get("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "monitor",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "farmweb.urls"
WSGI_APPLICATION = "farmweb.wsgi.application"

TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [],
    "APP_DIRS": True,
    "OPTIONS": {"context_processors": [
        "django.template.context_processors.request",
        "django.contrib.auth.context_processors.auth",
        "django.contrib.messages.context_processors.messages",
        "monitor.context.ga4",
    ]},
}]

FARM_DB = os.environ.get("FARM_DB", str(REPO_DIR / "output" / "farm.db"))
DATABASES = {
    "default": {"ENGINE": "django.db.backends.sqlite3", "NAME": os.environ.get("WEB_DB", str(BASE_DIR / "web.sqlite3"))},
    "farm": {"ENGINE": "django.db.backends.sqlite3", "NAME": FARM_DB,
             "OPTIONS": {"timeout": 20}},       # 제어 프로그램이 쓰는 중이면 잠시 기다림
}
DATABASE_ROUTERS = ["farmweb.routers.FarmRouter"]

# GA4 측정 ID (예: G-XXXXXXXXXX). 비워 두면 분석 코드를 넣지 않는다.
GA4_MEASUREMENT_ID = os.environ.get("GA4_MEASUREMENT_ID", "")

LOGIN_URL = "/admin/login/"
LANGUAGE_CODE = "ko-kr"
TIME_ZONE = "Asia/Seoul"
USE_I18N = True
USE_TZ = False                 # 스마트팜 DB 시각은 현지 시각 문자열
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
