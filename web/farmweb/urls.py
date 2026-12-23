from django.contrib import admin
from django.urls import include, path

admin.site.site_header = "방울토마토 스마트팜 관리자"
admin.site.site_title = "스마트팜 관리자"
admin.site.index_title = "목표값·경보·기록 관리"
admin.site.site_url = "/"          # 관리자 화면의 '사이트 보기' → 관제 화면

urlpatterns = [
    path("admin/", admin.site.urls),
    path("", include("monitor.urls")),
]
