from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

import pandas as pd

from core.config import DATA_CLEAN_PATH, DATA_DIR, GEO_COORDS, SEGMENT_DICT


class RFMDataEngine:
    """Quản lý đọc tệp Parquet/CSV, tổng hợp bảng RFM và thống kê thị trường quốc tế."""

    def __init__(self) -> None:
        self.rfm_cache: Optional[pd.DataFrame] = None
        self.market_cache: Optional[Dict[str, Any]] = None
        self.last_error: Optional[str] = None

    def clear_cache(self) -> None:
        self.rfm_cache = None
        self.market_cache = None
        self.last_error = None

    def resolve_data_file(self) -> Optional[str]:
        if os.path.exists(DATA_CLEAN_PATH):
            return DATA_CLEAN_PATH
        if os.path.isdir(DATA_DIR):
            for fname in os.listdir(DATA_DIR):
                if fname.endswith((".parquet", ".csv")):
                    return os.path.join(DATA_DIR, fname)
        return None

    @staticmethod
    def load_raw_dataframe(file_path: str) -> pd.DataFrame:
        if file_path.endswith(".parquet"):
            return pd.read_parquet(file_path)
        return pd.read_csv(file_path)

    def get_rfm_table(self, model: Any = None, model_error: Optional[str] = None) -> Optional[pd.DataFrame]:
        if self.rfm_cache is not None:
            return self.rfm_cache

        target_path = self.resolve_data_file()
        if not target_path:
            self.last_error = f"Không tìm thấy tệp dữ liệu trong thư mục {DATA_DIR}"
            return None

        try:
            df = self.load_raw_dataframe(target_path)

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
                    self.last_error = (
                        f"Thiếu cột RFM trong {os.path.basename(target_path)}. "
                        f"Các cột hiện có: {list(df.columns)}"
                    )
                    return None

                df = df.dropna(subset=[cid_col]).copy()
                df[date_col] = pd.to_datetime(df[date_col])
                snapshot_date = df[date_col].max() + pd.Timedelta(days=1)

                agg_spec: Dict[str, Any] = {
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
                self.last_error = f"Model chưa được nạp ({model_error})"
                return None

            features = rfm[["Recency", "Frequency", "Monetary"]]
            preds = model.predict(features)
            rfm["SegmentCode"] = preds.astype(int)
            rfm["SegmentName"] = [SEGMENT_DICT.get(int(p), "Khác") for p in preds]

            self.last_error = None
            self.rfm_cache = rfm
            return self.rfm_cache
        except Exception as exc:
            self.last_error = f"Lỗi tổng hợp RFM: {exc}"
            return None

    def get_market_insights(self) -> Optional[Dict[str, Any]]:
        if self.market_cache is not None:
            return self.market_cache

        target_path = self.resolve_data_file()
        if not target_path:
            return None

        df = self.load_raw_dataframe(target_path)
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

        agg_dict: Dict[str, Any] = {"revenue": (amt_col, "sum")}
        if inv_col:
            agg_dict["orders"] = (inv_col, "nunique")
        if cid_col:
            agg_dict["customers"] = (cid_col, "nunique")

        country_grp = df.groupby("Country").agg(**agg_dict).reset_index()
        if "orders" not in country_grp.columns:
            country_grp["orders"] = 0

        total_revenue = float(df[amt_col].sum())
        total_countries = int(df["Country"].nunique())

        country_grp["percentage"] = (country_grp["revenue"] / total_revenue) * 100
        country_grp = country_grp.sort_values(by="revenue", ascending=False)

        top_country = country_grp.iloc[0]["Country"]
        intl_revenue = float(total_revenue - country_grp.iloc[0]["revenue"])
        intl_ratio = round((intl_revenue / total_revenue) * 100, 1)

        globe_points: List[Dict[str, Any]] = []
        max_rev = country_grp["revenue"].max()
        for _, row in country_grp.iterrows():
            c_name = row["Country"]
            coords = GEO_COORDS.get(c_name, {"lat": 0.0, "lon": 0.0})
            size = 8 + int((row["revenue"] / max_rev) * 20)
            globe_points.append({
                "name": c_name,
                "lat": coords["lat"],
                "lon": coords["lon"],
                "rev": round(row["revenue"], 2),
                "orders": int(row["orders"]),
                "percentage": round(row["percentage"], 2),
                "size": size,
            })

        top_table = [
            {
                "country": row["Country"],
                "revenue": round(row["revenue"], 2),
                "percentage": round(row["percentage"], 1),
            }
            for _, row in country_grp.head(6).iterrows()
        ]

        self.market_cache = {
            "kpi": {
                "total_countries": total_countries,
                "top_country": top_country,
                "total_revenue_str": f"${round(total_revenue / 1_000_000, 2)}M USD",
                "intl_ratio_str": f"{intl_ratio}% Tổng Lượng",
            },
            "globe_points": globe_points,
            "top_table": top_table,
        }
        return self.market_cache

    def compute_normalized_scores(self, recency: float, frequency: float, monetary: float) -> List[float]:
        if self.rfm_cache is not None and len(self.rfm_cache) > 0:
            r_pct = float((self.rfm_cache["Recency"] >= recency).mean() * 100)
            f_pct = float((self.rfm_cache["Frequency"] <= frequency).mean() * 100)
            m_pct = float((self.rfm_cache["Monetary"] <= monetary).mean() * 100)
            return [round(r_pct, 1), round(f_pct, 1), round(m_pct, 1)]

        r_score = max(5.0, min(100.0, 100.0 - (recency / 365.0) * 100.0))
        f_score = max(5.0, min(100.0, (frequency / 30.0) * 100.0))
        m_score = max(5.0, min(100.0, (monetary / 5000.0) * 100.0))
        return [round(r_score, 1), round(f_score, 1), round(m_score, 1)]


rfm_engine = RFMDataEngine()