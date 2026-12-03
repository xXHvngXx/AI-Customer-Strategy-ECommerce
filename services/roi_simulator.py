from __future__ import annotations

import numpy as np
import pandas as pd

from core.config import SEGMENT_DICT
from services.xgb_service import xgb_service


def simulate_campaign_roi(
    recency: float,
    frequency: float,
    monetary: float,
    campaign_cost: float = 15.0,
    discount_rate: float = 0.10,
    expected_freq_boost: float = 1.0,
    expected_monetary_boost: float = 120.0,
    recency_reset_days: float = 7.0,
) -> dict:
    if xgb_service.model is None:
        raise RuntimeError("Mô hình XGBoost chưa được nạp vào bộ nhớ.")

    feature_cols = ["Recency", "Frequency", "Monetary"]

    # 1. Trạng thái hiện tại (Baseline)
    df_before = pd.DataFrame(
        [{"Recency": float(recency), "Frequency": float(frequency), "Monetary": float(monetary)}]
    )
    probs_before = xgb_service.model.predict_proba(df_before[feature_cols])[0]
    pred_before = int(np.argmax(probs_before))

    # 2. Trạng thái sau tác động chiến dịch (Counterfactual)
    new_recency = float(min(recency, recency_reset_days))
    new_frequency = float(frequency + max(0.0, expected_freq_boost))
    new_monetary = float(monetary + max(0.0, expected_monetary_boost))

    df_after = pd.DataFrame(
        [{"Recency": new_recency, "Frequency": new_frequency, "Monetary": new_monetary}]
    )
    probs_after = xgb_service.model.predict_proba(df_after[feature_cols])[0]
    pred_after = int(np.argmax(probs_after))

    # 3. Tính toán bài toán kinh tế (Net Incremental Revenue & ROI)
    gross_incremental = max(0.0, new_monetary - monetary)
    discount_deduction = gross_incremental * max(0.0, min(1.0, discount_rate))
    net_incremental_revenue = gross_incremental - discount_deduction
    net_profit = net_incremental_revenue - max(0.0, campaign_cost)
    roi_percent = (net_profit / campaign_cost * 100.0) if campaign_cost > 0 else 0.0

    vip_index = 2  # Giả định lớp 2 là nhóm giá trị cao nhất theo thứ tự sắp xếp Monetary
    vip_prob_lift = float((probs_after[vip_index] - probs_before[vip_index]) * 100.0)

    return {
        "before": {
            "rfm": {"Recency": recency, "Frequency": frequency, "Monetary": monetary},
            "segment_id": pred_before,
            "segment_name": SEGMENT_DICT.get(pred_before, f"Nhóm {pred_before}"),
            "probabilities": {
                SEGMENT_DICT.get(i, f"Nhóm {i}"): round(float(p) * 100, 2)
                for i, p in enumerate(probs_before)
            },
        },
        "after": {
            "rfm": {"Recency": new_recency, "Frequency": new_frequency, "Monetary": new_monetary},
            "segment_id": pred_after,
            "segment_name": SEGMENT_DICT.get(pred_after, f"Nhóm {pred_after}"),
            "probabilities": {
                SEGMENT_DICT.get(i, f"Nhóm {i}"): round(float(p) * 100, 2)
                for i, p in enumerate(probs_after)
            },
        },
        "impact": {
            "segment_upgraded": pred_after > pred_before,
            "vip_probability_lift_pct": round(vip_prob_lift, 2),
            "gross_incremental_revenue": round(gross_incremental, 2),
            "discount_cost": round(discount_deduction, 2),
            "campaign_fixed_cost": round(campaign_cost, 2),
            "net_profit": round(net_profit, 2),
            "roi_percent": round(roi_percent, 2),
            "recommendation": (
                "Khả thi — Nên triển khai chiến dịch"
                if net_profit > 0
                else "Rủi ro lỗ — Cần giảm chi phí ưu đãi hoặc chọn lại tệp mục tiêu"
            ),
        },
    }