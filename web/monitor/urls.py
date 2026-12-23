from django.contrib.auth.views import LogoutView
from django.urls import path

from . import views

urlpatterns = [
    path("", views.dashboard, name="dashboard"),
    path("api/status/", views.api_status, name="api_status"),
    path("api/series/", views.api_series, name="api_series"),
    path("api/alerts/<int:alert_id>/ack/", views.api_ack, name="api_ack"),
    path("logout/", LogoutView.as_view(next_page="/admin/login/?next=/"), name="logout"),
]
