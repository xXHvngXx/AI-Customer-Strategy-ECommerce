from __future__ import annotations

import os
from typing import Dict

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

DATA_DIR = os.path.join(BASE_DIR, "data")
MODELS_DIR = os.path.join(BASE_DIR, "models")

DATA_CLEAN_PATH = os.path.join(DATA_DIR, "clean_online_retail.parquet")
MODEL_PATH = os.path.join(MODELS_DIR, "best_ecommerce_model.joblib")
SCALER_PATH = os.path.join(MODELS_DIR, "scaler.joblib")

SEGMENT_DICT: Dict[int, str] = {
    0: "Khách Hàng Thường",
    1: "Khách Ngủ Đông",
    2: "Khách VIP (Cá Mập)",
}

DEFAULT_STRATEGIES: Dict[int, str] = {
    0: "Phân bổ vào danh sách Email Marketing hàng tháng. Gợi ý combo sản phẩm liên quan để tăng giá trị trung bình đơn hàng (AOV).",
    1: "Kích hoạt lại cấp tốc! Gửi SMS/Email cá nhân hóa kèm Voucher Flash Sale giảm 25%–30% có thời hạn 48 giờ.",
    2: "Phân quyền chăm sóc 1-1 cho Account Manager. Miễn phí vận chuyển toàn quốc và mời trải nghiệm sớm bộ sưu tập đặc quyền.",
}

GEO_COORDS: Dict[str, Dict[str, float]] = {
    "United Kingdom": {"lat": 55.3781, "lon": -3.4360},
    "EIRE": {"lat": 53.1424, "lon": -7.6921},
    "Germany": {"lat": 51.1657, "lon": 10.4515},
    "France": {"lat": 46.2276, "lon": 2.2137},
    "Netherlands": {"lat": 52.1326, "lon": 5.2913},
    "Australia": {"lat": -25.2744, "lon": 133.7751},
    "Spain": {"lat": 40.4637, "lon": -3.7492},
    "Switzerland": {"lat": 46.8182, "lon": 8.2275},
    "Belgium": {"lat": 50.5039, "lon": 4.4699},
    "Sweden": {"lat": 60.1282, "lon": 18.6435},
    "Japan": {"lat": 36.2048, "lon": 138.2529},
    "Portugal": {"lat": 39.3999, "lon": -8.2245},
    "USA": {"lat": 37.0902, "lon": -95.7129},
    "Norway": {"lat": 60.4720, "lon": 8.4689},
    "Italy": {"lat": 41.8719, "lon": 12.5674},
    "Channel Islands": {"lat": 49.3723, "lon": -2.3644},
    "Finland": {"lat": 61.9241, "lon": 25.7482},
    "Cyprus": {"lat": 35.1264, "lon": 33.4299},
    "Austria": {"lat": 47.5162, "lon": 14.5501},
    "Denmark": {"lat": 56.2639, "lon": 9.5018},
    "Poland": {"lat": 51.9194, "lon": 19.1451},
    "Greece": {"lat": 39.0742, "lon": 21.8243},
    "Singapore": {"lat": 1.3521, "lon": 103.8198},
    "Lebanon": {"lat": 33.8547, "lon": 35.8623},
    "Canada": {"lat": 56.1304, "lon": -106.3468},
    "Israel": {"lat": 31.0461, "lon": 34.8516},
    "Iceland": {"lat": 64.9631, "lon": -19.0208},
    "Brazil": {"lat": -14.2350, "lon": -51.9253},
    "RSA": {"lat": -30.5595, "lon": 22.9375},
    "Bahrain": {"lat": 26.0667, "lon": 50.5577},
    "United Arab Emirates": {"lat": 23.4241, "lon": 53.8478},
    "Malta": {"lat": 35.9375, "lon": 14.3754},
    "Lithuania": {"lat": 55.1694, "lon": 23.8813},
    "Czech Republic": {"lat": 49.8175, "lon": 15.4730},
    "European Community": {"lat": 50.8503, "lon": 4.3517},
    "Saudi Arabia": {"lat": 23.8859, "lon": 45.0792},
}