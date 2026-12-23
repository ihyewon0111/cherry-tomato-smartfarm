"""monitor 앱의 모델은 스마트팜 DB(farm)로, 나머지는 웹 DB(default)로 보낸다."""


class FarmRouter:
    app = "monitor"

    def db_for_read(self, model, **hints):
        return "farm" if model._meta.app_label == self.app else None

    def db_for_write(self, model, **hints):
        return "farm" if model._meta.app_label == self.app else None

    def allow_relation(self, a, b, **hints):
        if a._meta.app_label == self.app and b._meta.app_label == self.app:
            return True
        return None

    def allow_migrate(self, db, app_label, **hints):
        # 스마트팜 DB의 표는 제어 프로그램(smartfarm/db.py)이 만든다. 웹은 표를 만들거나 바꾸지 않는다.
        if db == "farm" or app_label == self.app:
            return False
        return None
