"""스마트팜 DB(13개 표)를 Django 모델로 연결한다.

표는 제어 프로그램(smartfarm/db.py)이 만들고 기록하므로, 여기서는 managed = False로 두어
웹이 표 구조를 바꾸지 않게 한다. 웹이 값을 고치는 곳은 생육 단계 목표값과 경보 확인 여부 두 곳뿐이다.
"""
from django.db import models

FK = dict(on_delete=models.DO_NOTHING, db_constraint=False)


class Farm(models.Model):
    farm_id = models.IntegerField(primary_key=True)
    name = models.TextField("농장 이름")
    location = models.TextField("위치", null=True)
    area_m2 = models.FloatField("면적(m²)", null=True)

    class Meta:
        managed, db_table, verbose_name, verbose_name_plural = False, "farm", "농장", "농장"

    def __str__(self):
        return self.name


class Zone(models.Model):
    zone_id = models.IntegerField(primary_key=True)
    farm = models.ForeignKey(Farm, db_column="farm_id", verbose_name="농장", **FK)
    name = models.TextField("구역 이름")
    area_m2 = models.FloatField("면적(m²)", null=True)

    class Meta:
        managed, db_table, verbose_name, verbose_name_plural = False, "zone", "재배 구역", "재배 구역"

    def __str__(self):
        return self.name


class StageTarget(models.Model):
    stage_id = models.IntegerField(primary_key=True)
    name = models.TextField("생육 단계", unique=True)
    start_day = models.IntegerField("시작일(재배 N일째)")
    day_temp_min = models.FloatField("낮 온도 최저(℃)", null=True)
    day_temp_max = models.FloatField("낮 온도 최고(℃)", null=True)
    night_temp_min = models.FloatField("밤 온도 최저(℃)", null=True)
    night_temp_max = models.FloatField("밤 온도 최고(℃)", null=True)
    hum_min = models.FloatField("습도 최저(%)", null=True)
    hum_max = models.FloatField("습도 최고(%)", null=True)
    ec_min = models.FloatField("EC 최저(dS/m)", null=True)
    ec_max = models.FloatField("EC 최고(dS/m)", null=True)
    ph_min = models.FloatField("pH 최저", null=True)
    ph_max = models.FloatField("pH 최고", null=True)
    dli_target = models.FloatField("하루 빛 목표(DLI)", null=True)
    photoperiod = models.IntegerField("최대 조명 시간(h)", null=True)

    class Meta:
        managed, db_table = False, "stage_target"
        verbose_name = verbose_name_plural = "생육 단계 목표값"
        ordering = ["start_day"]

    def __str__(self):
        return self.name


class CropBatch(models.Model):
    batch_id = models.IntegerField(primary_key=True)
    zone = models.ForeignKey(Zone, db_column="zone_id", verbose_name="구역", **FK)
    variety = models.TextField("품종")
    sow_date = models.TextField("파종일")
    tray_cells = models.IntegerField("트레이 칸 수", null=True)
    germination_rate = models.FloatField("발아율", null=True)
    current_stage = models.ForeignKey(StageTarget, db_column="current_stage_id", null=True,
                                      verbose_name="현재 단계", **FK)

    class Meta:
        managed, db_table = False, "crop_batch"
        verbose_name = verbose_name_plural = "작기"

    def __str__(self):
        return f"{self.variety} ({self.sow_date} 파종)"


class Sensor(models.Model):
    sensor_id = models.IntegerField(primary_key=True)
    zone = models.ForeignKey(Zone, db_column="zone_id", verbose_name="구역", **FK)
    kind = models.TextField("종류")
    unit = models.TextField("단위", null=True)
    valid_min = models.FloatField("정상 범위 최저", null=True)
    valid_max = models.FloatField("정상 범위 최고", null=True)

    class Meta:
        managed, db_table = False, "sensor"
        verbose_name = verbose_name_plural = "센서"

    def __str__(self):
        return self.kind


class Actuator(models.Model):
    actuator_id = models.IntegerField(primary_key=True)
    zone = models.ForeignKey(Zone, db_column="zone_id", verbose_name="구역", **FK)
    kind = models.TextField("종류")

    class Meta:
        managed, db_table = False, "actuator"
        verbose_name = verbose_name_plural = "장치"

    def __str__(self):
        return self.kind


class SensorReading(models.Model):
    reading_id = models.IntegerField(primary_key=True)
    sensor = models.ForeignKey(Sensor, db_column="sensor_id", verbose_name="센서", **FK)
    ts = models.TextField("시각")
    value = models.FloatField("값")
    is_valid = models.BooleanField("정상 범위", default=True)

    class Meta:
        managed, db_table = False, "sensor_reading"
        verbose_name = verbose_name_plural = "센서 측정 기록"


class ControlLog(models.Model):
    log_id = models.IntegerField(primary_key=True)
    actuator = models.ForeignKey(Actuator, db_column="actuator_id", verbose_name="장치", **FK)
    ts = models.TextField("시각")
    state = models.BooleanField("켜짐")
    reason = models.TextField("이유", null=True)

    class Meta:
        managed, db_table = False, "control_log"
        verbose_name = verbose_name_plural = "장치 동작 기록"


class Alert(models.Model):
    alert_id = models.IntegerField(primary_key=True)
    zone = models.ForeignKey(Zone, db_column="zone_id", verbose_name="구역", **FK)
    ts = models.TextField("시각")
    level = models.TextField("등급")          # INFO / WARN / CRITICAL
    message = models.TextField("내용")
    acknowledged = models.BooleanField("확인함", default=False)

    class Meta:
        managed, db_table = False, "alert"
        verbose_name = verbose_name_plural = "경보"
        ordering = ["-ts"]

    def __str__(self):
        return f"[{self.level}] {self.message}"


class PollinationLog(models.Model):
    # 이 표는 (작기, 날짜) 두 칸이 함께 기본키이다. Django는 칸 하나짜리 기본키가 필요하므로
    # SQLite가 모든 행에 붙여 두는 숨은 번호(rowid)를 기본키로 쓴다.
    rowid = models.IntegerField(primary_key=True, db_column="rowid")
    batch = models.ForeignKey(CropBatch, db_column="batch_id", verbose_name="작기", **FK)
    date = models.TextField("날짜")
    new_flowers = models.IntegerField("새로 핀 꽃", null=True)
    bee_visits = models.FloatField("꽃당 벌 방문", null=True)
    vibration = models.BooleanField("진동수분기 가동", null=True)
    pollinated = models.IntegerField("수분된 꽃", null=True)

    class Meta:
        managed, db_table = False, "pollination_log"
        verbose_name = verbose_name_plural = "수분 기록"


class Fruit(models.Model):
    fruit_id = models.TextField("열매 번호", primary_key=True)
    batch = models.ForeignKey(CropBatch, db_column="batch_id", verbose_name="작기", **FK)
    truss_no = models.IntegerField("화방 번호", null=True)
    set_date = models.TextField("착과일", null=True)
    red_ratio = models.FloatField("붉은 비율", null=True)
    ripeness = models.TextField("숙도", null=True)
    harvested_at = models.TextField("수확일", null=True)

    class Meta:
        managed, db_table = False, "fruit"
        verbose_name = verbose_name_plural = "열매"


class HarvestLog(models.Model):
    harvest_id = models.IntegerField(primary_key=True)
    batch = models.ForeignKey(CropBatch, db_column="batch_id", verbose_name="작기", **FK)
    date = models.TextField("날짜")
    fruit_count = models.IntegerField("수확 개수")
    est_weight_g = models.FloatField("추정 무게(g)", null=True)

    class Meta:
        managed, db_table = False, "harvest_log"
        verbose_name = verbose_name_plural = "수확 기록"


class DailySummary(models.Model):
    rowid = models.IntegerField(primary_key=True, db_column="rowid")   # PollinationLog와 같은 이유
    batch = models.ForeignKey(CropBatch, db_column="batch_id", verbose_name="작기", **FK)
    date = models.TextField("날짜")
    stage = models.ForeignKey(StageTarget, db_column="stage_id", null=True, verbose_name="생육 단계", **FK)
    avg_temp = models.FloatField("평균 온도", null=True)
    temp_in_range_pct = models.FloatField("온도 목표 유지율(%)", null=True)
    dli = models.FloatField("빛 총량(DLI)", null=True)
    led_hours = models.FloatField("LED 시간", null=True)
    ec = models.FloatField("EC", null=True)
    ph = models.FloatField("pH", null=True)

    class Meta:
        managed, db_table = False, "daily_summary"
        verbose_name = verbose_name_plural = "일별 요약"
