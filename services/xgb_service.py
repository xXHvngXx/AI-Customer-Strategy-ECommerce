from __future__ import annotations

import io
import os
import time
from typing import Any, Dict, Optional

import joblib
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import accuracy_score, confusion_matrix, precision_recall_fscore_support
from sklearn.preprocessing import StandardScaler

from core.config import DEFAULT_STRATEGIES, MODEL_PATH, SCALER_PATH, SEGMENT_DICT
from services.rfm_engine import rfm_engine


class XGBoostStrategyService:
    """Dịch vụ suy diễn, kiểm định và phân tích độ nhạy mô hình XGBoost."""

    def __init__(self) -> None:
        self.model: Any = None
        self.load_error: Optional[str] = None
        self.lab_cache: Optional[Dict[str, Any]] = None
        self._load_model()

    def _load_model(self) -> None:
        try:
            self.model = joblib.load(MODEL_PATH)
            self.load_error = None
        except Exception as exc:
            self.model = None
            self.load_error = str(exc)
            print(f"Lỗi nạp model: {exc}")

    def clear_lab_cache(self) -> None:
        self.lab_cache = None

    def get_diagnostics(self) -> Dict[str, Any]:
        params = self.model.get_params()
        xgb_params = self.model.get_xgb_params() if hasattr(self.model, "get_xgb_params") else {}

        n_estimators = params.get("n_estimators") or xgb_params.get("n_estimators") or 100
        max_depth = params.get("max_depth") or xgb_params.get("max_depth") or 6
        learning_rate = params.get("learning_rate") or xgb_params.get("learning_rate") or 0.3
        objective = params.get("objective") or xgb_params.get("objective") or "multi:softprob"

        raw_importances = [float(v) for v in getattr(self.model, "feature_importances_", [0.96, 0.02, 0.02])]
        total_imp = sum(raw_importances) or 1.0
        norm_importances = [round((v / total_imp) * 100, 2) for v in raw_importances]
        feature_names = list(getattr(self.model, "feature_names_in_", ["Recency", "Frequency", "Monetary"]))

        rfm_df = rfm_engine.get_rfm_table(model=self.model, model_error=self.load_error)
        total_customers = int(len(rfm_df)) if rfm_df is not None else 0

        segment_stats = []
        if rfm_df is not None and "SegmentCode" in rfm_df.columns and len(rfm_df) > 0:
            for code, name in SEGMENT_DICT.items():
                sub = rfm_df[rfm_df["SegmentCode"].astype(int) == int(code)]
                segment_stats.append({
                    "code": code,
                    "name": name,
                    "count": int(len(sub)),
                    "revenue": round(float(sub["Monetary"].sum()), 2),
                    "avg_recency": round(float(sub["Recency"].mean()), 1) if len(sub) > 0 else 0,
                    "avg_frequency": round(float(sub["Frequency"].mean()), 1) if len(sub) > 0 else 0,
                    "avg_monetary": round(float(sub["Monetary"].mean()), 2) if len(sub) > 0 else 0,
                })

        return {
            "status": "ok",
            "algorithm": type(self.model).__name__,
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
            "rfm_error": rfm_engine.last_error,
            "segments": SEGMENT_DICT,
            "strategies": DEFAULT_STRATEGIES,
        }

    @staticmethod
    def _align_kmeans_labels(rfm_df: pd.DataFrame, raw_labels: np.ndarray) -> np.ndarray:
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
            vip_cluster: 2,
        }
        return np.array([mapping[int(lbl)] for lbl in raw_labels], dtype=int)

    def get_lab_metrics(self) -> Dict[str, Any]:
        if self.lab_cache is not None:
            return self.lab_cache

        rfm_df = rfm_engine.get_rfm_table(model=self.model, model_error=self.load_error)
        if rfm_df is None or len(rfm_df) == 0:
            raise ValueError(rfm_engine.last_error or "Chưa có dữ liệu RFM")

        X = rfm_df[["Recency", "Frequency", "Monetary"]]
        y_pred = self.model.predict(X).astype(int)
        probs = self.model.predict_proba(X)

        scaler = joblib.load(SCALER_PATH) if os.path.exists(SCALER_PATH) else StandardScaler().fit(X)
        X_scaled = scaler.transform(X)

        kmeans = KMeans(n_clusters=3, random_state=42, n_init=10)
        raw_km = kmeans.fit_predict(X_scaled)
        y_true = self._align_kmeans_labels(rfm_df, raw_km)

        labels = [0, 1, 2]
        cm = confusion_matrix(y_true, y_pred, labels=labels).tolist()
        prec, rec, f1, sup = precision_recall_fscore_support(y_true, y_pred, labels=labels, zero_division=0)
        acc = round(float(accuracy_score(y_true, y_pred)) * 100, 2)
        macro_f1 = round(float(np.mean(f1)) * 100, 2)

        class_report = [
            {
                "code": c,
                "name": SEGMENT_DICT[c],
                "precision": round(float(prec[idx]) * 100, 2),
                "recall": round(float(rec[idx]) * 100, 2),
                "f1": round(float(f1[idx]) * 100, 2),
                "support": int(sup[idx]),
            }
            for idx, c in enumerate(labels)
        ]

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
                "predicted_name": SEGMENT_DICT[pred_c],
                "confidence": round(float(max_probs[int(i)]) * 100, 2),
                "p0": round(float(probs[int(i)][0]) * 100, 2),
                "p1": round(float(probs[int(i)][1]) * 100, 2),
                "p2": round(float(probs[int(i)][2]) * 100, 2),
            })

        self.lab_cache = {
            "status": "ok",
            "accuracy": acc,
            "macro_f1": macro_f1,
            "total_evaluated": int(len(rfm_df)),
            "labels": [SEGMENT_DICT[c] for c in labels],
            "confusion_matrix": cm,
            "class_report": class_report,
            "borderline_cases": borderline_cases,
        }
        return self.lab_cache

    def run_sensitivity_sweep(
        self, sweep_feature: str, recency: float, frequency: float, monetary: float
    ) -> Dict[str, Any]:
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
            "Monetary": grid if sweep_feature == "Monetary" else np.full(len(grid), monetary),
        })

        probs = self.model.predict_proba(df_sweep)
        return {
            "status": "ok",
            "feature": sweep_feature,
            "x_values": [round(float(v), 1) for v in grid],
            "p0": [round(float(p[0]) * 100, 2) for p in probs],
            "p1": [round(float(p[1]) * 100, 2) for p in probs],
            "p2": [round(float(p[2]) * 100, 2) for p in probs],
        }

    def predict_single(self, recency: float, frequency: float, monetary: float) -> Dict[str, Any]:
        rfm_engine.get_rfm_table(model=self.model, model_error=self.load_error)

        t0 = time.perf_counter()
        input_data = pd.DataFrame({
            "Recency": [int(round(recency))],
            "Frequency": [int(round(frequency))],
            "Monetary": [float(monetary)],
        })
        pred_code = int(self.model.predict(input_data)[0])
        probs = self.model.predict_proba(input_data)[0]
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)

        segment_name = SEGMENT_DICT.get(pred_code, "Không xác định")
        prob_breakdown = {
            SEGMENT_DICT[i]: round(float(probs[i]) * 100, 2) for i in range(len(probs))
        }

        return {
            "code": pred_code,
            "segment": segment_name,
            "confidence": round(float(probs[pred_code]) * 100, 2),
            "probabilities": prob_breakdown,
            "radar_scores": rfm_engine.compute_normalized_scores(recency, frequency, monetary),
            "latency_ms": latency_ms,
            "strategy": DEFAULT_STRATEGIES.get(pred_code, ""),
        }

    def predict_batch_csv(self, csv_bytes: bytes) -> Dict[str, Any]:
        df = pd.read_csv(io.BytesIO(csv_bytes))
        required_cols = ["Recency", "Frequency", "Monetary"]
        if not all(col in df.columns for col in required_cols):
            raise ValueError("File CSV thiếu các cột bắt buộc: Recency, Frequency, Monetary")

        clean_input = df[required_cols].dropna()
        if len(clean_input) == 0:
            raise ValueError("File CSV không có dòng dữ liệu RFM hợp lệ.")

        t0 = time.perf_counter()
        df = df.loc[clean_input.index].copy()
        predictions = self.model.predict(df[required_cols])
        probs = self.model.predict_proba(df[required_cols])
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)

        df["Segment_Code"] = [int(p) for p in predictions]
        df["Phan_Khuc_AI"] = [SEGMENT_DICT[int(p)] for p in predictions]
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
            "csv_content": csv_buffer.getvalue(),
        }


xgb_service = XGBoostStrategyService()