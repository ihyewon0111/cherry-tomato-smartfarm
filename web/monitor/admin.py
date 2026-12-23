"""관리자 사이트.

- 생육 단계 목표값: 고칠 수 있다. 제어 프로그램이 매 주기 DB에서 다시 읽으므로 다음 제어부터 반영된다.
- 경보: '확인함'만 바꿀 수 있다. 여러 건을 골라 한 번에 확인 처리할 수 있다.
- 나머지 기록: 보기만 가능하다 (측정·동작 기록을 사람이 고치면 안 되므로).
"""
from django.contrib import admin

from . import models as m


class ReadOnlyAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(m.StageTarget)
class StageTargetAdmin(admin.ModelAdmin):
    list_display = ("name", "start_day", "day_temp_min", "day_temp_max", "night_temp_min", "night_temp_max",
                    "hum_min", "hum_max", "ec_min", "ec_max", "ph_min", "ph_max", "dli_target")
    readonly_fields = ("name",)
    fieldsets = (
        (None, {"fields": ("name", "start_day")}),
        ("온도(℃)", {"fields": (("day_temp_min", "day_temp_max"), ("night_temp_min", "night_temp_max"))}),
        ("습도·양액", {"fields": (("hum_min", "hum_max"), ("ec_min", "ec_max"), ("ph_min", "ph_max"))}),
        ("빛", {"fields": ("dli_target", "photoperiod")}),
    )

    def has_add_permission(self, request):          # 단계 자체를 늘리고 줄이는 것은 코드에서
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def save_model(self, request, obj, form, change):
        pairs = [("day_temp_min", "day_temp_max"), ("night_temp_min", "night_temp_max"),
                 ("hum_min", "hum_max"), ("ec_min", "ec_max"), ("ph_min", "ph_max")]
        for lo, hi in pairs:                         # 최저가 최고보다 크면 제어가 꼬이므로 막는다
            a, b = getattr(obj, lo), getattr(obj, hi)
            if a is not None and b is not None and a > b:
                setattr(obj, lo, b)
                setattr(obj, hi, a)
                self.message_user(request, f"{form.fields[lo].label}와 최고값이 뒤바뀌어 있어 바로잡았습니다.")
        super().save_model(request, obj, form, change)


@admin.register(m.Alert)
class AlertAdmin(admin.ModelAdmin):
    list_display = ("ts", "level", "message", "acknowledged")
    list_filter = ("acknowledged", "level")
    search_fields = ("message",)
    readonly_fields = ("zone", "ts", "level", "message")
    actions = ["acknowledge"]

    @admin.action(description="선택한 경보를 확인 처리")
    def acknowledge(self, request, queryset):
        n = queryset.update(acknowledged=True)
        self.message_user(request, f"경보 {n}건을 확인 처리했습니다.")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(m.SensorReading)
class SensorReadingAdmin(ReadOnlyAdmin):
    list_display = ("ts", "sensor", "value", "is_valid")
    list_filter = ("sensor__kind", "is_valid")
    list_select_related = ("sensor",)
    ordering = ("-reading_id",)
    show_full_result_count = False                 # 수십만 건이라 전체 개수 세기를 생략

@admin.register(m.ControlLog)
class ControlLogAdmin(ReadOnlyAdmin):
    list_display = ("ts", "actuator", "state", "reason")
    list_filter = ("actuator__kind", "state")
    list_select_related = ("actuator",)
    ordering = ("-log_id",)
    show_full_result_count = False


@admin.register(m.DailySummary)
class DailySummaryAdmin(ReadOnlyAdmin):
    list_display = ("date", "stage", "avg_temp", "temp_in_range_pct", "dli", "led_hours", "ec", "ph")
    list_select_related = ("stage",)
    ordering = ("-date",)


@admin.register(m.HarvestLog)
class HarvestLogAdmin(ReadOnlyAdmin):
    list_display = ("date", "fruit_count", "est_weight_g")
    ordering = ("-date",)


@admin.register(m.PollinationLog)
class PollinationLogAdmin(ReadOnlyAdmin):
    list_display = ("date", "new_flowers", "bee_visits", "vibration", "pollinated")
    ordering = ("-date",)


@admin.register(m.Fruit)
class FruitAdmin(ReadOnlyAdmin):
    list_display = ("fruit_id", "truss_no", "set_date", "red_ratio", "ripeness", "harvested_at")
    list_filter = ("ripeness",)


for model in (m.Farm, m.Zone, m.CropBatch, m.Sensor, m.Actuator):
    admin.site.register(model, ReadOnlyAdmin)
