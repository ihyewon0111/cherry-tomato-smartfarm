from django.conf import settings


def ga4(request):
    """모든 화면에서 GA4 측정 ID를 쓸 수 있게 한다."""
    return {"GA4_ID": settings.GA4_MEASUREMENT_ID}
