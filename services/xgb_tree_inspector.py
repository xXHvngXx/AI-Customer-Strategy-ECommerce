from __future__ import annotations

from typing import Any, Dict, List, Optional

import pandas as pd


class XGBoostTreeInspector:
    """Phân tích cấu trúc nội tại của rừng cây quyết định (Booster) bên trong XGBClassifier."""

    DEFAULT_FEATURES = ["Recency", "Frequency", "Monetary"]

    def __init__(self) -> None:
        self._inspection_cache: Optional[Dict[str, Any]] = None

    def clear_cache(self) -> None:
        self._inspection_cache = None

    def _normalize_score_dict(self, raw_scores: Dict[str, float], feature_names: List[str]) -> Dict[str, float]:
        """Chuẩn hóa điểm số Weight / Gain / Cover về tỷ lệ phần trăm (%) theo đúng tên đặc trưng."""
        alias_map = {f"f{idx}": name for idx, name in enumerate(feature_names)}
        mapped = {name: 0.0 for name in feature_names}

        for k, v in raw_scores.items():
            clean_key = alias_map.get(k, k)
            if clean_key in mapped:
                mapped[clean_key] = float(v)

        total = sum(mapped.values()) or 1.0
        return {name: round((val / total) * 100, 2) for name, val in mapped.items()}

    def inspect_booster(self, model: Any) -> Dict[str, Any]:
        """Trích xuất toàn bộ thống kê cây, 3 loại Feature Importance và Top luật chia nhánh."""
        if self._inspection_cache is not None:
            return self._inspection_cache

        booster = model.get_booster()
        feature_names = list(getattr(model, "feature_names_in_", self.DEFAULT_FEATURES))
        alias_map = {f"f{idx}": name for idx, name in enumerate(feature_names)}

        # 1. Tính 3 chỉ số tầm quan trọng chuẩn của XGBoost: weight, gain, cover
        weight_pct = self._normalize_score_dict(booster.get_score(importance_type="weight"), feature_names)
        gain_pct = self._normalize_score_dict(booster.get_score(importance_type="gain"), feature_names)
        cover_pct = self._normalize_score_dict(booster.get_score(importance_type="cover"), feature_names)

        importance_comparison = [
            {
                "feature": feat,
                "weight_pct": weight_pct[feat],
                "gain_pct": gain_pct[feat],
                "cover_pct": cover_pct[feat],
            }
            for feat in feature_names
        ]

        # 2. Giải phẫu toàn bộ các nút trong rừng cây qua trees_to_dataframe()
        trees_df: pd.DataFrame = booster.trees_to_dataframe()
        total_trees = int(trees_df["Tree"].nunique())
        total_nodes = int(len(trees_df))

        leaf_nodes = trees_df[trees_df["Feature"] == "Leaf"]
        split_nodes = trees_df[trees_df["Feature"] != "Leaf"].copy()

        split_nodes["FeatureName"] = split_nodes["Feature"].map(lambda f: alias_map.get(f, f))

        # 3. Trích xuất Top 12 nút chia nhánh có Information Gain cao nhất
        top_splits_df = split_nodes.sort_values(by="Gain", ascending=False).head(12)
        top_split_rules: List[Dict[str, Any]] = []
        for _, row in top_splits_df.iterrows():
            feat_name = str(row["FeatureName"])
            threshold = round(float(row["Split"]), 2)
            top_split_rules.append({
                "tree_id": int(row["Tree"]),
                "node_id": str(row["ID"]),
                "feature": feat_name,
                "threshold": threshold,
                "rule_text": f"{feat_name} < {threshold}",
                "gain": round(float(row["Gain"]), 2),
                "cover": round(float(row["Cover"]), 1),
            })

        # 4. Thống kê ngưỡng cắt trung vị & biên độ của từng biến trên toàn bộ rừng cây
        threshold_summary: List[Dict[str, Any]] = []
        for feat in feature_names:
            sub = split_nodes[split_nodes["FeatureName"] == feat]
            if len(sub) > 0:
                threshold_summary.append({
                    "feature": feat,
                    "split_count": int(len(sub)),
                    "min_split": round(float(sub["Split"].min()), 2),
                    "median_split": round(float(sub["Split"].median()), 2),
                    "max_split": round(float(sub["Split"].max()), 2),
                    "avg_gain": round(float(sub["Gain"].mean()), 2),
                })
            else:
                threshold_summary.append({
                    "feature": feat,
                    "split_count": 0,
                    "min_split": 0.0,
                    "median_split": 0.0,
                    "max_split": 0.0,
                    "avg_gain": 0.0,
                })

        self._inspection_cache = {
            "status": "ok",
            "architecture": {
                "total_boosted_trees": total_trees,
                "total_nodes": total_nodes,
                "total_split_nodes": int(len(split_nodes)),
                "total_leaf_nodes": int(len(leaf_nodes)),
                "avg_leaves_per_tree": round(len(leaf_nodes) / max(total_trees, 1), 1),
            },
            "importance_comparison": importance_comparison,
            "threshold_summary": threshold_summary,
            "top_split_rules": top_split_rules,
        }
        return self._inspection_cache


xgb_tree_inspector = XGBoostTreeInspector()