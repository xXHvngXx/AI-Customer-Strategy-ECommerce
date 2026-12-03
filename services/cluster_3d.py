from __future__ import annotations

import os
import joblib
import numpy as np
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score
from sklearn.preprocessing import StandardScaler

from core.config import SCALER_PATH, SEGMENT_DICT
from services.rfm_engine import rfm_engine
from services.xgb_service import XGBoostStrategyService, xgb_service


def build_3d_cluster_analysis(sample_limit: int = 800) -> dict:
    if xgb_service.model is None:
        raise RuntimeError("Mô hình XGBoost chưa được nạp.")

    rfm_df = rfm_engine.get_rfm_table(model=xgb_service.model, model_error=xgb_service.load_error)
    if rfm_df is None or len(rfm_df) == 0:
        raise ValueError(rfm_engine.last_error or "Chưa có dữ liệu RFM.")

    rfm_df = rfm_df.copy()
    feature_cols = ["Recency", "Frequency", "Monetary"]
    X = rfm_df[feature_cols]

    scaler = joblib.load(SCALER_PATH) if os.path.exists(SCALER_PATH) else StandardScaler().fit(X)
    X_scaled = scaler.transform(X)

    kmeans = KMeans(n_clusters=3, random_state=42, n_init=10)
    raw_clusters = kmeans.fit_predict(X_scaled)
    kmeans_labels = XGBoostStrategyService._align_kmeans_labels(rfm_df, raw_clusters)

    xgb_probs = xgb_service.model.predict_proba(X)
    xgb_labels = np.argmax(xgb_probs, axis=1)
    xgb_confidence = np.max(xgb_probs, axis=1)

    rfm_df["kmeans_label"] = kmeans_labels
    rfm_df["xgb_label"] = xgb_labels
    rfm_df["confidence"] = np.round(xgb_confidence * 100.0, 2)
    rfm_df["is_disagreement"] = rfm_df["kmeans_label"] != rfm_df["xgb_label"]

    sil_score = float(silhouette_score(X_scaled, kmeans_labels))

    centroids = []
    for seg_id in range(3):
        sub = rfm_df[rfm_df["xgb_label"] == seg_id]
        centroids.append(
            {
                "segment_id": seg_id,
                "segment_name": SEGMENT_DICT.get(seg_id, f"Nhóm {seg_id}"),
                "count": int(len(sub)),
                "Recency": round(float(sub["Recency"].mean()), 2) if len(sub) else 0.0,
                "Frequency": round(float(sub["Frequency"].mean()), 2) if len(sub) else 0.0,
                "Monetary": round(float(sub["Monetary"].mean()), 2) if len(sub) else 0.0,
            }
        )

    disagreements = rfm_df[rfm_df["is_disagreement"]].sort_values(by="confidence").head(25)
    borderline_records = [
        {
            "customer_id": int(row["Customer ID"]),
            "Recency": float(row["Recency"]),
            "Frequency": float(row["Frequency"]),
            "Monetary": round(float(row["Monetary"]), 2),
            "kmeans_segment": SEGMENT_DICT.get(int(row["kmeans_label"])),
            "xgb_segment": SEGMENT_DICT.get(int(row["xgb_label"])),
            "confidence_pct": float(row["confidence"]),
        }
        for _, row in disagreements.iterrows()
    ]

    sampled_df = (
        rfm_df.sample(n=min(sample_limit, len(rfm_df)), random_state=42)
        if len(rfm_df) > sample_limit
        else rfm_df
    )

    points = [
        {
            "customer_id": int(row["Customer ID"]),
            "Recency": float(row["Recency"]),
            "Frequency": float(row["Frequency"]),
            "Monetary": round(float(row["Monetary"]), 2),
            "segment_id": int(row["xgb_label"]),
            "segment_name": SEGMENT_DICT.get(int(row["xgb_label"])),
            "confidence_pct": float(row["confidence"]),
            "is_disagreement": bool(row["is_disagreement"]),
        }
        for _, row in sampled_df.iterrows()
    ]

    return {
        "total_customers": int(len(rfm_df)),
        "sampled_points_count": int(len(points)),
        "silhouette_score": round(sil_score, 4),
        "disagreement_count": int(rfm_df["is_disagreement"].sum()),
        "centroids": centroids,
        "borderline_cases": borderline_records,
        "points": points,
    }