"""카메라로 열매를 찾고 익은 정도를 판정한다 (FR-06).

1) 사진을 HSV 색 공간으로 바꿔 빨강·주황·노랑 계열(익어 가는 열매 색) 영역을 찾는다.
2) 덩어리(윤곽)마다 일정 크기 이상이면 열매 하나로 본다.
3) 덩어리 안 픽셀마다 '진짜 빨강인가'를 색상(Hue)으로 판정한 뒤, 기존 harvest.Fruit에 넘겨
   '빨간 비율 80% 이상 = 수확' 규칙을 그대로 쓴다.
   ※ 시뮬레이션용 RGB 규칙(R > 1.4×G)은 주황도 빨강으로 센다. 실제 사진에서는 덜 익은 주황 열매를
     수확하게 되므로, 조명 밝기에도 덜 흔들리는 색상 기준으로 바꿨다 (v3.0 시험에서 발견).
4) 사진 아래쪽에 있을수록 먼저 달린 송이(낮은 송이 번호)로 본다.

한계: 초록 열매는 잎과 색이 같아 찾지 못한다(수확 대상이 아니므로 수확 지시에는 영향 없음).
정확도를 높이려면 학습된 객체 검출 모델(YOLO 등)로 바꾸고, find_fruits()만 교체하면 된다.
"""
import cv2
import numpy as np

from smartfarm.harvest import Fruit

from .base import FruitCamera

# OpenCV HSV: H 0~179, S/V 0~255
RIPENING_RANGES = [((0, 80, 60), (35, 255, 255)),     # 빨강~주황~노랑
                   ((160, 80, 60), (179, 255, 255))]  # 빨강(색상환 끝)
MAX_PIXELS = 400
RED_HUE = (10, 170)          # H ≤ 10 또는 H ≥ 170 이면 빨강
RED_PIXEL, OTHER_PIXEL = (220, 30, 30), (120, 120, 60)   # harvest.is_red()가 각각 참/거짓으로 읽는 대표색


def is_red_hsv(h: int, s: int, v: int) -> bool:
    return (h <= RED_HUE[0] or h >= RED_HUE[1]) and s >= 100 and v >= 60


def find_fruits(image_bgr: np.ndarray, min_area: int = 300, truss_bands: int = 6) -> list:
    hsv = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2HSV)
    mask = np.zeros(hsv.shape[:2], np.uint8)
    for lo, hi in RIPENING_RANGES:
        mask |= cv2.inRange(hsv, np.array(lo, np.uint8), np.array(hi, np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    height = image_bgr.shape[0]
    fruits = []
    for i, c in enumerate(sorted(contours, key=lambda c: -cv2.boundingRect(c)[1])):
        if cv2.contourArea(c) < min_area:
            continue
        one = np.zeros(mask.shape, np.uint8)
        cv2.drawContours(one, [c], -1, 255, thickness=cv2.FILLED)
        ys, xs = np.nonzero(one)
        step = max(1, len(ys) // MAX_PIXELS)
        pixels = [RED_PIXEL if is_red_hsv(int(h), int(s_), int(v)) else OTHER_PIXEL
                  for h, s_, v in hsv[ys[::step], xs[::step]]]
        x, y, w, h = cv2.boundingRect(c)
        bottom = y + h
        truss = min(truss_bands, 1 + int((height - bottom) / height * truss_bands))
        fruits.append(Fruit(f"cam-{len(fruits) + 1}", truss=truss, pixels=pixels))
    return fruits


class OpenCVSource:
    """USB 카메라 (cv2.VideoCapture)."""

    def __init__(self, index: int = 0):
        self.index = index

    def capture(self) -> np.ndarray:
        cap = cv2.VideoCapture(self.index)
        try:
            ok, frame = cap.read()
            if not ok:
                raise IOError("카메라에서 사진을 받지 못했습니다.")
            return frame
        finally:
            cap.release()


class PiCameraSource:
    """라즈베리파이 카메라 모듈 (picamera2, apt로 설치)."""

    def capture(self) -> np.ndarray:
        from picamera2 import Picamera2
        cam = Picamera2()
        try:
            cam.configure(cam.create_still_configuration(main={"format": "RGB888"}))
            cam.start()
            return cam.capture_array()   # RGB888 설정은 OpenCV와 같은 BGR 순서로 담긴다
        finally:
            cam.close()


class CameraFruitDetector(FruitCamera):
    def __init__(self, source, min_area: int = 300, truss_bands: int = 6, save_dir: str = None):
        self.source, self.min_area, self.truss_bands, self.save_dir = source, min_area, truss_bands, save_dir

    def capture_fruits(self) -> list:
        img = self.source.capture()
        if self.save_dir:                         # 판정 근거로 사진 보관
            import os
            import time
            os.makedirs(self.save_dir, exist_ok=True)
            cv2.imwrite(os.path.join(self.save_dir, time.strftime("%Y%m%d_%H%M.jpg")), img)
        return find_fruits(img, self.min_area, self.truss_bands)
