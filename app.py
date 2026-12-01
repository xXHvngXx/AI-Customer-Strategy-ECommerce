from __future__ import annotations

import io
import os
import time
from typing import Optional

import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "models", "best_ecommerce_model.joblib")
DATA_DIR = os.path.join(BASE_DIR, "data")
DATA_CLEAN_PATH = os.path.join(DATA_DIR, "clean_online_retail.parquet")

app = FastAPI(title="AI Customer Strategy - Enterprise Web")

app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))

model_load_error: Optional[str] = None
try:
    model = joblib.load(MODEL_PATH)
except Exception as e:
    model_load_error = str(e)
    print(f"Lỗi nạp model: {e}")
    model = None

segment_dict = {
    0: "Khách Hàng Thường",
    1: "Khách Ngủ Đông",
    2: "Khách VIP (Cá Mập)"
}

default_strategies = {
    0: "Phân bổ vào danh sách Email Marketing hàng tháng. Gợi ý combo sản phẩm liên quan để tăng giá trị trung bình đơn hàng (AOV).",
    1: "Kích hoạt lại cấp tốc! Gửi SMS/Email cá nhân hóa kèm Voucher Flash Sale giảm 25%–30% có thời hạn 48 giờ.",
    2: "Phân quyền chăm sóc 1-1 cho Account Manager. Miễn phí vận chuyển toàn quốc và mời trải nghiệm sớm bộ sưu tập đặc quyền."
}

market_insights_cache = None
rfm_customers_cache: Optional[pd.DataFrame] = None
rfm_last_error: Optional[str] = None


def resolve_data_file() -> Optional[str]:
    if os.path.exists(DATA_CLEAN_PATH):
        return DATA_CLEAN_PATH
    if os.path.isdir(DATA_DIR):
        for fname in os.listdir(DATA_DIR):
            if fname.endswith((".parquet", ".csv")):
                return os.path.join(DATA_DIR, fname)
    return None


def load_raw_dataframe(file_path: str) -> pd.DataFrame:
    if file_path.endswith(".parquet"):
        return pd.read_parquet(file_path)
    return pd.read_csv(file_path)


def get_rfm_table() -> Optional[pd.DataFrame]:
    global rfm_customers_cache, rfm_last_error
    if rfm_customers_cache is not None:
        return rfm_customers_cache

    target_path = resolve_data_file()
    if not target_path:
        rfm_last_error = f"Không tìm thấy tệp dữ liệu trong thư mục {DATA_DIR}"
        return None

    try:
        df = load_raw_dataframe(target_path)

        if all(c in df.columns for c in ["Recency", "Frequency", "Monetary"]):
            rfm = df.copy()
            if "Customer ID" not in rfm.columns:
                rfm["Customer ID"] = range(10000, 10000 + len(rfm))
            if "Country" not in rfm.columns:
                rfm["Country"] = "United Kingdom"
            if "LastOrder" not in rfm.columns:
                rfm["LastOrder"] = "N/A"
        else:
            cid_col = next((c for c in ["Customer ID", "CustomerID", "customer_id"] if c in df.columns), None)
            inv_col = next((c for c in ["Invoice", "InvoiceNo", "invoice"] if c in df.columns), None)
            date_col = next((c for c in ["InvoiceDate", "invoice_date"] if c in df.columns), None)
            amt_col = next((c for c in ["TotalAmount", "TotalPrice", "Monetary"] if c in df.columns), None)

            if amt_col is None and "Quantity" in df.columns:
                price_col = next((c for c in ["Price", "UnitPrice"] if c in df.columns), None)
                if price_col:
                    df["TotalAmount"] = df["Quantity"] * df[price_col]
                    amt_col = "TotalAmount"

            if not all([cid_col, inv_col, date_col, amt_col]):
                rfm_last_error = f"Thiếu cột RFM trong {os.path.basename(target_path)}. Các cột hiện có: {list(df.columns)}"
                return None

            df = df.dropna(subset=[cid_col]).copy()
            df[date_col] = pd.to_datetime(df[date_col])
            snapshot_date = df[date_col].max() + pd.Timedelta(days=1)

            agg_spec = {
                "Recency": (date_col, lambda x: int((snapshot_date - x.max()).days)),
                "Frequency": (inv_col, "count"),
                "Monetary": (amt_col, "sum"),
                "LastOrder": (date_col, "max"),
            }
            if "Country" in df.columns:
                agg_spec["Country"] = ("Country", "first")

            rfm = df.groupby(cid_col).agg(**agg_spec).reset_index()
            rfm = rfm.rename(columns={cid_col: "Customer ID"})
            if "Country" not in rfm.columns:
                rfm["Country"] = "United Kingdom"
            rfm["LastOrder"] = rfm["LastOrder"].dt.strftime("%Y-%m-%d")

        rfm["Monetary"] = rfm["Monetary"].round(2)

        if model is None:
            rfm_last_error = f"Model chưa được nạp ({model_load_error})"
            return None

        features = rfm[["Recency", "Frequency", "Monetary"]]
        preds = model.predict(features)
        rfm["SegmentCode"] = preds.astype(int)
        rfm["SegmentName"] = [segment_dict.get(int(p), "Khác") for p in preds]

        rfm_last_error = None
        rfm_customers_cache = rfm
        return rfm_customers_cache
    except Exception as e:
        rfm_last_error = f"Lỗi tổng hợp RFM: {str(e)}"
        return None


def get_market_insights():
    global market_insights_cache
    if market_insights_cache is not None:
        return market_insights_cache

    target_path = resolve_data_file()
    if not target_path:
        return None

    df = load_raw_dataframe(target_path)
    if "Country" not in df.columns:
        return None

    amt_col = next((c for c in ["TotalAmount", "TotalPrice", "Monetary"] if c in df.columns), None)
    if amt_col is None and "Quantity" in df.columns:
        price_col = next((c for c in ["Price", "UnitPrice"] if c in df.columns), None)
        if price_col:
            df["TotalAmount"] = df["Quantity"] * df[price_col]
            amt_col = "TotalAmount"

    inv_col = next((c for c in ["Invoice", "InvoiceNo", "invoice"] if c in df.columns), None)
    cid_col = next((c for c in ["Customer ID", "CustomerID", "customer_id"] if c in df.columns), None)

    if not amt_col:
        return None

    geo_coords = {
        'United Kingdom': {'lat': 55.3781, 'lon': -3.4360},
        'EIRE': {'lat': 53.1424, 'lon': -7.6921},
        'Germany': {'lat': 51.1657, 'lon': 10.4515},
        'France': {'lat': 46.2276, 'lon': 2.2137},
        'Netherlands': {'lat': 52.1326, 'lon': 5.2913},
        'Australia': {'lat': -25.2744, 'lon': 133.7751},
        'Spain': {'lat': 40.4637, 'lon': -3.7492},
        'Switzerland': {'lat': 46.8182, 'lon': 8.2275},
        'Belgium': {'lat': 50.5039, 'lon': 4.4699},
        'Sweden': {'lat': 60.1282, 'lon': 18.6435},
        'Japan': {'lat': 36.2048, 'lon': 138.2529},
        'Portugal': {'lat': 39.3999, 'lon': -8.2245},
        'USA': {'lat': 37.0902, 'lon': -95.7129},
        'Norway': {'lat': 60.4720, 'lon': 8.4689},
        'Italy': {'lat': 41.8719, 'lon': 12.5674},
        'Channel Islands': {'lat': 49.3723, 'lon': -2.3644},
        'Finland': {'lat': 61.9241, 'lon': 25.7482},
        'Cyprus': {'lat': 35.1264, 'lon': 33.4299},
        'Austria': {'lat': 47.5162, 'lon': 14.5501},
        'Denmark': {'lat': 56.2639, 'lon': 9.5018},
        'Poland': {'lat': 51.9194, 'lon': 19.1451},
        'Greece': {'lat': 39.0742, 'lon': 21.8243},
        'Singapore': {'lat': 1.3521, 'lon': 103.8198},
        'Lebanon': {'lat': 33.8547, 'lon': 35.8623},
        'Canada': {'lat': 56.1304, 'lon': -106.3468},
        'Israel': {'lat': 31.0461, 'lon': 34.8516},
        'Iceland': {'lat': 64.9631, 'lon': -19.0208},
        'Brazil': {'lat': -14.2350, 'lon': -51.9253},
        'RSA': {'lat': -30.5595, 'lon': 22.9375},
        'Bahrain': {'lat': 26.0667, 'lon': 50.5577},
        'United Arab Emirates': {'lat': 23.4241, 'lon': 53.8478},
        'Malta': {'lat': 35.9375, 'lon': 14.3754},
        'Lithuania': {'lat': 55.1694, 'lon': 23.8813},
        'Czech Republic': {'lat': 49.8175, 'lon': 15.4730},
        'European Community': {'lat': 50.8503, 'lon': 4.3517},
        'Saudi Arabia': {'lat': 23.8859, 'lon': 45.0792}
    }

    agg_dict = {'revenue': (amt_col, 'sum')}
    if inv_col:
        agg_dict['orders'] = (inv_col, 'nunique')
    if cid_col:
        agg_dict['customers'] = (cid_col, 'nunique')

    country_grp = df.groupby('Country').agg(**agg_dict).reset_index()
    if 'orders' not in country_grp.columns:
        country_grp['orders'] = 0

    total_revenue = float(df[amt_col].sum())
    total_countries = int(df['Country'].nunique())

    country_grp['percentage'] = (country_grp['revenue'] / total_revenue) * 100
    country_grp = country_grp.sort_values(by='revenue', ascending=False)

    top_country = country_grp.iloc[0]['Country']
    intl_revenue = float(total_revenue - country_grp.iloc[0]['revenue'])
    intl_ratio = round((intl_revenue / total_revenue) * 100, 1)

    globe_points = []
    max_rev = country_grp['revenue'].max()
    for _, row in country_grp.iterrows():
        c_name = row['Country']
        coords = geo_coords.get(c_name, {'lat': 0.0, 'lon': 0.0})
        size = 8 + int((row['revenue'] / max_rev) * 20)
        globe_points.append({
            'name': c_name,
            'lat': coords['lat'],
            'lon': coords['lon'],
            'rev': round(row['revenue'], 2),
            'orders': int(row['orders']),
            'percentage': round(row['percentage'], 2),
            'size': size
        })

    top_table = [
        {
            'country': row['Country'],
            'revenue': round(row['revenue'], 2),
            'percentage': round(row['percentage'], 1)
        }
        for _, row in country_grp.head(6).iterrows()
    ]

    market_insights_cache = {
        'kpi': {
            'total_countries': total_countries,
            'top_country': top_country,
            'total_revenue_str': f"${round(total_revenue / 1_000_000, 2)}M USD",
            'intl_ratio_str': f"{intl_ratio}% Tổng Lượng"
        },
        'globe_points': globe_points,
        'top_table': top_table
    }
    return market_insights_cache


@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})


@app.get("/api/market-insights")
def api_market_insights():
    data = get_market_insights()
    if not data:
        return JSONResponse({"status": "error", "message": "Chưa tìm thấy dữ liệu thị trường hợp lệ"}, status_code=404)
    return JSONResponse(data)


@app.get("/api/model-diagnostics")
def api_model_diagnostics():
    if model is None:
        return JSONResponse({"status": "error", "message": "Model chưa được nạp"}, status_code=500)

    params = model.get_params()
    xgb_params = model.get_xgb_params() if hasattr(model, "get_xgb_params") else {}

    n_estimators = params.get("n_estimators") or xgb_params.get("n_estimators") or 100
    max_depth = params.get("max_depth") or xgb_params.get("max_depth") or 6
    learning_rate = params.get("learning_rate") or xgb_params.get("learning_rate") or 0.3
    objective = params.get("objective") or xgb_params.get("objective") or "multi:softprob"

    raw_importances = [float(v) for v in getattr(model, "feature_importances_", [0.96, 0.02, 0.02])]
    total_imp = sum(raw_importances) or 1.0
    norm_importances = [round((v / total_imp) * 100, 2) for v in raw_importances]
    feature_names = list(getattr(model, "feature_names_in_", ["Recency", "Frequency", "Monetary"]))

    rfm_df = get_rfm_table()
    total_customers = int(len(rfm_df)) if rfm_df is not None else 0

    segment_stats = []
    if rfm_df is not None and "SegmentCode" in rfm_df.columns and len(rfm_df) > 0:
        for code, name in segment_dict.items():
            sub = rfm_df[rfm_df["SegmentCode"].astype(int) == int(code)]
            segment_stats.append({
                "code": code,
                "name": name,
                "count": int(len(sub)),
                "revenue": round(float(sub["Monetary"].sum()), 2),
                "avg_recency": round(float(sub["Recency"].mean()), 1) if len(sub) > 0 else 0,
                "avg_frequency": round(float(sub["Frequency"].mean()), 1) if len(sub) > 0 else 0,
                "avg_monetary": round(float(sub["Monetary"].mean()), 2) if len(sub) > 0 else 0
            })

    return {
        "status": "ok",
        "algorithm": type(model).__name__,
        "n_estimators": n_estimators,
        "max_depth": max_depth,
        "learning_rate": learning_rate,
        "objective": objective,
        "features": feature_names,
        "feature_importances": {
            name: val for name, val in zip(feature_names, norm_importances)
        },
        "total_customers_indexed": total_customers,
        "segment_stats": segment_stats,
        "rfm_error": rfm_last_error,
        "segments": segment_dict,
        "strategies": default_strategies
    }


@app.get("/api/customer/{customer_id}")
def api_lookup_customer(customer_id: int):
    rfm_df = get_rfm_table()
    if rfm_df is None:
        return JSONResponse({"status": "error", "message": rfm_last_error or "Chưa có dữ liệu khách hàng"}, status_code=404)

    match = rfm_df[rfm_df["Customer ID"] == customer_id]
    if match.empty:
        sample_ids = rfm_df["Customer ID"].head(5).tolist()
        return JSONResponse(
            {"status": "not_found", "message": f"Không tìm thấy Customer ID {customer_id}. Ví dụ ID hợp lệ: {sample_ids}"},
            status_code=404
        )

    row = match.iloc[0]
    return {
        "status": "ok",
        "customer_id": int(row["Customer ID"]),
        "recency": int(row["Recency"]),
        "frequency": int(row["Frequency"]),
        "monetary": float(row["Monetary"]),
        "country": row["Country"],
        "last_order": row["LastOrder"]
    }


@app.post("/api/cache/clear")
def api_clear_cache():
    global market_insights_cache, rfm_customers_cache, rfm_last_error
    market_insights_cache = None
    rfm_customers_cache = None
    rfm_last_error = None
    return {"status": "ok", "message": "Đã giải phóng cache dữ liệu thị trường và bảng RFM."}


def compute_normalized_scores(recency: float, frequency: float, monetary: float) -> list[float]:
    rfm_df = get_rfm_table()
    if rfm_df is not None and len(rfm_df) > 0:
        r_pct = float((rfm_df["Recency"] >= recency).mean() * 100)
        f_pct = float((rfm_df["Frequency"] <= frequency).mean() * 100)
        m_pct = float((rfm_df["Monetary"] <= monetary).mean() * 100)
        return [round(r_pct, 1), round(f_pct, 1), round(m_pct, 1)]

    r_score = max(5.0, min(100.0, 100.0 - (recency / 365.0) * 100.0))
    f_score = max(5.0, min(100.0, (frequency / 30.0) * 100.0))
    m_score = max(5.0, min(100.0, (monetary / 5000.0) * 100.0))
    return [round(r_score, 1), round(f_score, 1), round(m_score, 1)]


xgb_lab_cache = None


def align_kmeans_labels(rfm_df: pd.DataFrame, raw_labels: np.ndarray) -> np.ndarray:
    """Ánh xạ nhãn K-Means về đúng chuẩn cụm của hệ thống:
    0: Khách Hàng Thường | 1: Khách Ngủ Đông (Recency cao nhất) | 2: Khách VIP (Monetary cao nhất)
    """
    temp = rfm_df[["Recency", "Frequency", "Monetary"]].copy()
    temp["cluster"] = raw_labels
    means = temp.groupby("cluster").mean()

    vip_cluster = int(means["Monetary"].idxmax())
    remaining = [c for c in means.index if int(c) != vip_cluster]
    dormant_cluster = int(means.loc[remaining, "Recency"].idxmax())
    regular_cluster = [int(c) for c in remaining if int(c) != dormant_cluster][0]

    mapping = {
        regular_cluster: 0,
        dormant_cluster: 1,
        vip_cluster: 2
    }
    return np.array([mapping[int(lbl)] for lbl in raw_labels], dtype=int)


@app.get("/xgb-lab", response_class=HTMLResponse)
async def xgb_lab_page(request: Request):
    return templates.TemplateResponse("xgb_lab.html", {"request": request})


@app.get("/api/xgb-lab-metrics")
def api_xgb_lab_metrics():
    global xgb_lab_cache
    if xgb_lab_cache is not None:
        return JSONResponse(xgb_lab_cache)

    if model is None:
        return JSONResponse({"status": "error", "message": "Chưa nạp được mô hình XGBoost"}, status_code=500)

    rfm_df = get_rfm_table()
    if rfm_df is None or len(rfm_df) == 0:
        return JSONResponse({"status": "error", "message": rfm_last_error or "Chưa có dữ liệu RFM"}, status_code=404)

    from sklearn.cluster import KMeans
    from sklearn.metrics import accuracy_score, confusion_matrix, precision_recall_fscore_support
    from sklearn.preprocessing import StandardScaler

    X = rfm_df[["Recency", "Frequency", "Monetary"]]
    y_pred = model.predict(X).astype(int)
    probs = model.predict_proba(X)

    scaler_path = os.path.join(BASE_DIR, "models", "scaler.joblib")
    scaler = joblib.load(scaler_path) if os.path.exists(scaler_path) else StandardScaler().fit(X)
    X_scaled = scaler.transform(X)

    kmeans = KMeans(n_clusters=3, random_state=42, n_init=10)
    raw_km = kmeans.fit_predict(X_scaled)
    y_true = align_kmeans_labels(rfm_df, raw_km)

    labels = [0, 1, 2]
    cm = confusion_matrix(y_true, y_pred, labels=labels).tolist()
    prec, rec, f1, sup = precision_recall_fscore_support(y_true, y_pred, labels=labels, zero_division=0)
    acc = round(float(accuracy_score(y_true, y_pred)) * 100, 2)
    macro_f1 = round(float(np.mean(f1)) * 100, 2)

    class_report = [
        {
            "code": c,
            "name": segment_dict[c],
            "precision": round(float(prec[idx]) * 100, 2),
            "recall": round(float(rec[idx]) * 100, 2),
            "f1": round(float(f1[idx]) * 100, 2),
            "support": int(sup[idx])
        }
        for idx, c in enumerate(labels)
    ]

    # Top 15 khách hàng vùng biên (độ tự tin dự báo thấp nhất)
    max_probs = probs.max(axis=1)
    borderline_idx = np.argsort(max_probs)[:15]
    borderline_cases = []
    for i in borderline_idx:
        row = rfm_df.iloc[int(i)]
        pred_c = int(y_pred[int(i)])
        borderline_cases.append({
            "customer_id": int(row["Customer ID"]),
            "recency": int(row["Recency"]),
            "frequency": int(row["Frequency"]),
            "monetary": round(float(row["Monetary"]), 2),
            "predicted_code": pred_c,
            "predicted_name": segment_dict[pred_c],
            "confidence": round(float(max_probs[int(i)]) * 100, 2),
            "p0": round(float(probs[int(i)][0]) * 100, 2),
            "p1": round(float(probs[int(i)][1]) * 100, 2),
            "p2": round(float(probs[int(i)][2]) * 100, 2)
        })

    xgb_lab_cache = {
        "status": "ok",
        "accuracy": acc,
        "macro_f1": macro_f1,
        "total_evaluated": int(len(rfm_df)),
        "labels": [segment_dict[c] for c in labels],
        "confusion_matrix": cm,
        "class_report": class_report,
        "borderline_cases": borderline_cases
    }
    return JSONResponse(xgb_lab_cache)


@app.post("/api/xgb-sensitivity")
async def api_xgb_sensitivity(
    sweep_feature: str = Form("Recency"),
    recency: float = Form(30),
    frequency: float = Form(150),
    monetary: float = Form(3000)
):
    if model is None:
        return JSONResponse({"status": "error", "message": "Model chưa nạp"}, status_code=500)

    if sweep_feature == "Recency":
        grid = np.linspace(1, 500, 50)
    elif sweep_feature == "Frequency":
        grid = np.linspace(1, 6000, 50)
    else:
        sweep_feature = "Monetary"
        grid = np.linspace(50, 250000, 50)

    df_sweep = pd.DataFrame({
        "Recency": grid if sweep_feature == "Recency" else np.full(len(grid), recency),
        "Frequency": grid if sweep_feature == "Frequency" else np.full(len(grid), frequency),
        "Monetary": grid if sweep_feature == "Monetary" else np.full(len(grid), monetary)
    })

    probs = model.predict_proba(df_sweep)
    return {
        "status": "ok",
        "feature": sweep_feature,
        "x_values": [round(float(v), 1) for v in grid],
        "p0": [round(float(p[0]) * 100, 2) for p in probs],
        "p1": [round(float(p[1]) * 100, 2) for p in probs],
        "p2": [round(float(p[2]) * 100, 2) for p in probs]
    }

@app.post("/predict-single-json")
async def predict_single_json(
    recency: float = Form(...),
    frequency: float = Form(...),
    monetary: float = Form(...)
):
    if model is None:
        return JSONResponse({"error": "Chưa tải được mô hình AI!"}, status_code=500)

    if recency < 0 or frequency < 1 or monetary <= 0:
        return JSONResponse(
            {"error": "Giá trị RFM không hợp lệ (Recency >= 0, Frequency >= 1, Monetary > 0)."},
            status_code=400
        )

    t0 = time.perf_counter()
    input_data = pd.DataFrame({
        "Recency": [int(round(recency))],
        "Frequency": [int(round(frequency))],
        "Monetary": [float(monetary)]
    })
    pred_code = int(model.predict(input_data)[0])
    probs = model.predict_proba(input_data)[0]
    latency_ms = round((time.perf_counter() - t0) * 1000, 2)

    segment_name = segment_dict.get(pred_code, "Không xác định")
    prob_breakdown = {
        segment_dict[i]: round(float(probs[i]) * 100, 2) for i in range(len(probs))
    }

    return {
        "code": pred_code,
        "segment": segment_name,
        "confidence": round(float(probs[pred_code]) * 100, 2),
        "probabilities": prob_breakdown,
        "radar_scores": compute_normalized_scores(recency, frequency, monetary),
        "latency_ms": latency_ms,
        "strategy": default_strategies.get(pred_code, "")
    }


@app.get("/api/sample-batch-csv")
def download_sample_batch_csv():
    rfm_df = get_rfm_table()
    if rfm_df is not None:
        sample = rfm_df[["Customer ID", "Recency", "Frequency", "Monetary"]].sample(min(20, len(rfm_df)), random_state=42)
    else:
        sample = pd.DataFrame({
            "Customer ID": [17850, 13047, 12583, 15100, 14688],
            "Recency": [2, 31, 4, 330, 7],
            "Frequency": [34, 10, 15, 3, 21],
            "Monetary": [5391.21, 3237.54, 7281.38, 876.00, 5630.87]
        })

    stream = io.StringIO()
    sample.to_csv(stream, index=False)
    return StreamingResponse(
        iter([stream.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=sample_rfm_customers.csv"}
    )


@app.post("/predict-batch-json")
async def predict_batch_json(file: UploadFile = File(...)):
    if model is None:
        return JSONResponse({"status": "error", "message": "Chưa tải được mô hình AI!"}, status_code=500)

    try:
        contents = await file.read()
        df = pd.read_csv(io.BytesIO(contents))

        required_cols = ["Recency", "Frequency", "Monetary"]
        if not all(col in df.columns for col in required_cols):
            return JSONResponse(
                {"status": "error", "message": "File CSV thiếu các cột bắt buộc: Recency, Frequency, Monetary"},
                status_code=400
            )

        clean_input = df[required_cols].dropna()
        if len(clean_input) == 0:
            return JSONResponse(
                {"status": "error", "message": "File CSV không có dòng dữ liệu RFM hợp lệ."},
                status_code=400
            )

        t0 = time.perf_counter()
        df = df.loc[clean_input.index].copy()
        predictions = model.predict(df[required_cols])
        probs = model.predict_proba(df[required_cols])
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)

        df["Segment_Code"] = [int(p) for p in predictions]
        df["Phan_Khuc_AI"] = [segment_dict[int(p)] for p in predictions]
        df["Do_Tin_Cay"] = [round(float(probs[idx][int(p)]) * 100, 1) for idx, p in enumerate(predictions)]

        summary = df["Phan_Khuc_AI"].value_counts().to_dict()
        csv_buffer = io.StringIO()
        df.to_csv(csv_buffer, index=False)

        return {
            "status": "ok",
            "total_records": int(len(df)),
            "latency_ms": latency_ms,
            "summary": summary,
            "columns": list(df.columns),
            "preview_rows": df.head(25).fillna("").to_dict(orient="records"),
            "csv_content": csv_buffer.getvalue()
        }
    except Exception as e:
        return JSONResponse({"status": "error", "message": f"Lỗi xử lý file: {str(e)}"}, status_code=400)


@app.post("/predict-batch", response_class=HTMLResponse)
async def predict_batch(request: Request, file: UploadFile = File(...)):
    if model is None:
        return templates.TemplateResponse("index.html", {"request": request, "batch_error": "Chưa tải được mô hình AI!"})

    try:
        contents = await file.read()
        df = pd.read_csv(io.BytesIO(contents))

        required_cols = ["Recency", "Frequency", "Monetary"]
        if not all(col in df.columns for col in required_cols):
            return templates.TemplateResponse(
                "index.html",
                {"request": request, "batch_error": "File CSV thiếu các cột: Recency, Frequency, Monetary"}
            )

        clean_input = df[required_cols].dropna()
        df = df.loc[clean_input.index].copy()
        predictions = model.predict(df[required_cols])
        df["Phân Khúc AI"] = [segment_dict[int(p)] for p in predictions]
        summary = df["Phân Khúc AI"].value_counts().to_dict()

        return templates.TemplateResponse("index.html", {
            "request": request,
            "batch_success": True,
            "total_records": len(df),
            "summary": summary,
            "table_html": df.head(15).to_html(classes="table table-dark table-striped", index=False)
        })
    except Exception as e:
        return templates.TemplateResponse("index.html", {"request": request, "batch_error": f"Lỗi đọc file: {str(e)}"})