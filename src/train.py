from __future__ import annotations

import os
import sys

import joblib
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from core.config import MODEL_PATH, SCALER_PATH
from services.rfm_engine import rfm_engine
from services.xgb_service import XGBoostStrategyService


def build_rfm_dataset() -> pd.DataFrame:
    target_path = rfm_engine.resolve_data_file()
    if not target_path:
        raise FileNotFoundError("Không tìm thấy tệp dữ liệu trong thư mục data/")

    df = rfm_engine.load_raw_dataframe(target_path)
    if all(c in df.columns for c in ["Recency", "Frequency", "Monetary"]):
        return df[["Recency", "Frequency", "Monetary"]].copy()

    cid_col = next(c for c in ["Customer ID", "CustomerID", "customer_id"] if c in df.columns)
    inv_col = next(c for c in ["Invoice", "InvoiceNo", "invoice"] if c in df.columns)
    date_col = next(c for c in ["InvoiceDate", "invoice_date"] if c in df.columns)
    amt_col = next((c for c in ["TotalAmount", "TotalPrice", "Monetary"] if c in df.columns), None)
    if amt_col is None:
        price_col = next(c for c in ["Price", "UnitPrice"] if c in df.columns)
        df["TotalAmount"] = df["Quantity"] * df[price_col]
        amt_col = "TotalAmount"

    df = df.dropna(subset=[cid_col]).copy()
    df[date_col] = pd.to_datetime(df[date_col])
    snapshot_date = df[date_col].max() + pd.Timedelta(days=1)

    rfm = (
        df.groupby(cid_col)
        .agg(
            Recency=(date_col, lambda x: int((snapshot_date - x.max()).days)),
            Frequency=(inv_col, "count"),
            Monetary=(amt_col, "sum"),
        )
        .reset_index()
    )
    rfm["Monetary"] = rfm["Monetary"].round(2)
    return rfm


def train_and_save_model() -> None:
    os.makedirs(os.path.dirname(MODEL_PATH), exist_ok=True)
    rfm_df = build_rfm_dataset()
    X = rfm_df[["Recency", "Frequency", "Monetary"]]

    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)

    kmeans = KMeans(n_clusters=3, random_state=42, n_init=10)
    raw_clusters = kmeans.fit_predict(X_scaled)
    y = XGBoostStrategyService._align_kmeans_labels(rfm_df, raw_clusters)

    model = XGBClassifier(
        n_estimators=100,
        max_depth=6,
        learning_rate=0.3,
        objective="multi:softprob",
        random_state=42,
        eval_metric="mlogloss",
    )
    model.fit(X, y)

    joblib.dump(model, MODEL_PATH)
    joblib.dump(scaler, SCALER_PATH)
    print(f"Đã huấn luyện xong trên {len(X)} khách hàng và lưu model tại: {MODEL_PATH}")


if __name__ == "__main__":
    train_and_save_model()