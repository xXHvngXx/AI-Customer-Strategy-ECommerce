<div align="center">
  <img src="banner.svg" alt="AI Customer Strategy Banner" width="100%"/>

  <br/>

  [![Python](https://img.shields.io/badge/Python-3.9%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
  [![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
  [![XGBoost](https://img.shields.io/badge/XGBoost-Core%20v2.1-2EA043?style=for-the-badge&logo=xgboost&logoColor=white)](https://xgboost.readthedocs.io/)
  [![Scikit-Learn](https://img.shields.io/badge/Scikit--Learn-KMeans%20%26%20Scaler-F7931E?style=for-the-badge&logo=scikitlearn&logoColor=white)](https://scikit-learn.org/)
  [![Plotly](https://img.shields.io/badge/Plotly.js-3D%20Telemetry-3F4F75?style=for-the-badge&logo=plotly&logoColor=white)](https://plotly.com/javascript/)
</div>

<br/>

## Tổng Quan Dự Án

**AI Customer Strategy — Enterprise Web** là hệ thống phân tích chiến lược khách hàng ứng dụng **Machine Learning (XGBoost & K-Means)** trên tập dữ liệu thương mại điện tử quốc tế **Online Retail II** (hơn **1,06 triệu** bản ghi giao dịch tại **36 quốc gia**).

Hệ thống chuyển đổi dữ liệu hóa đơn thô thành mô hình hành vi **RFM (Recency – Frequency – Monetary)**, tự động phân loại **5.862 khách hàng** theo thời gian thực với độ trễ suy diễn dưới **8ms**, đi kèm bảng điều khiển trực quan hóa 3D, phòng kiểm định ngưỡng cây quyết định và khuyến nghị hành động CRM tự động.

---

## Kiến Trúc & Các Phân Hệ Chính

| Phân Hệ | Route / Module | Chức Năng Cốt Lõi |
| :--- | :--- | :--- |
| **Bảng Điều Khiển Trung Tâm** | `/` (`index.html`) | Giám sát KPI mô hình, trọng số đặc trưng (`Recency`, `Frequency`, `Monetary`) và cơ cấu phân khúc khách hàng thực tế từ tệp Parquet. |
| **Bản Đồ Thị Trường 3D** | `/api/market-insights` | Quả địa cầu 3D tương tác (Plotly Orthographic Globe) trực quan hóa doanh thu, số lượng đơn hàng và tỷ trọng quốc tế trên 36 thị trường. |
| **Phân Tích Lô Dữ Liệu** | `/predict-batch-json` | Chấm điểm phân khúc hàng loạt qua tệp CSV, đo độ tin cậy từng bản ghi và xuất báo cáo kết quả trực tiếp. |
| **Truy Vấn & Mô Phỏng CRM** | `/api/customer/{id}` | Tra cứu nhanh hồ sơ theo `Customer ID` thực tế hoặc mô phỏng hành vi qua thanh trượt RFM, vẽ biểu đồ Radar bách phân vị và đề xuất kịch bản chăm sóc. |
| **Phòng Lab XGBoost** | `/xgb-lab` (`xgb_lab.html`) | Đánh giá **Confusion Matrix**, báo cáo **Precision / Recall / F1-Score**, mô phỏng đường cong biến thiên xác suất (`predict_proba`) và lọc Top 15 hồ sơ vùng biên. |

---

## Kết Quả Kiểm Định Mô Hình (Evaluation Metrics)

Mô hình `XGBClassifier` (`n_estimators=100`, `max_depth=6`, `learning_rate=0.3`, `multi:softprob`) đạt độ chính xác tổng thể **99.88%** và **Macro F1-Score 98.59%** trên toàn bộ tập khách hàng độc lập:

| Mã Cụm | Tên Phân Khúc | Số Lượng | Tỷ Trọng | Precision | Recall | F1-Score | Chiến Lược CRM Đề Xuất |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `0` | **Khách Hàng Thường** | 3,865 | 65.9% | 99.87% | 99.95% | **99.91%** | Email Marketing định kỳ & gợi ý combo tăng giá trị đơn hàng (AOV). |
| `1` | **Khách Ngủ Đông** | 1,985 | 33.9% | 99.90% | 99.80% | **99.85%** | Kích hoạt lại cấp tốc qua SMS/Email kèm Voucher Flash Sale 25%–30% trong 48h. |
| `2` | **Khách VIP (Cá Mập)** | 12 | 0.21% | 100.0% | 92.31% | **96.00%** | Chăm sóc 1-1 bởi Account Manager, miễn phí vận chuyển & đặc quyền trải nghiệm sớm. |

---

## Cấu Trúc Thư Mục

```text
AI-Customer-Strategy-ECommerce/
├── data/
│   └── clean_online_retail.parquet # Dữ liệu giao dịch đã làm sạch chuẩn cột
├── models/
│   ├── best_ecommerce_model.joblib # Trọng số mô hình XGBoost đã huấn luyện
│   └── scaler.joblib               # Bộ chuẩn hóa StandardScaler
├── notebooks/
│   └── 1_EDA_and_Clustering.ipynb  # Notebook khám phá dữ liệu, K-Means & huấn luyện XGBoost
├── src/
│   ├── train.py                    # Script huấn luyện lại mô hình
│   └── predict.py                  # Module suy diễn độc lập
├── static/
│   ├── css/style.css               # Giao diện Dark-Slate Enterprise UI
│   └── js/
│       ├── main.js                 # Logic biểu đồ & tương tác Dashboard chính
│       └── xgb_lab.js              # Logic Ma trận nhầm lẫn & Sensitivity Sweep
├── templates/
│   ├── index.html                  # Giao diện Command Center chính
│   └── xgb_lab.html                # Giao diện Phòng Lab XGBoost độc lập
├── app.py                          # Backend FastAPI & RESTful API Endpoints
├── banner.svg                      # Animated SVG Banner cho GitHub README
├── data_clean.py                   # Pipeline làm sạch dữ liệu Excel sang Parquet
├── requirements.txt                # Danh sách thư viện Python phụ thuộc
└── run.bat                         # Script khởi chạy nhanh trên Windows
```

---

## Hướng Dẫn Cài Đặt & Khởi Chạy

### 1. Cài đặt môi trường
```bash
git clone [https://github.com/xXHvngXx/AI-Customer-Strategy-ECommerce.git](https://github.com/xXHvngXx/AI-Customer-Strategy-ECommerce.git)
cd AI-Customer-Strategy-ECommerce

python -m venv venv
# Windows:
venv\Scripts\activate
# Linux / macOS:
source venv/bin/activate

pip install -r requirements.txt
```

### 2. Huấn luyện mô hình (nếu chưa có tệp trong `models/`)
```bash
python src/train.py
```

### 3. Khởi động máy chủ FastAPI
* **Cách 1 (Windows):** Nhấp đúp trực tiếp tệp `run.bat`.
* **Cách 2 (Terminal):**
  ```bash
  uvicorn app:app --host 127.0.0.1 --port 8000 --reload
  ```
* Truy cập hệ thống tại `http://127.0.0.1:8000` và Phòng Lab XGBoost tại `http://127.0.0.1:8000/xgb-lab`.
