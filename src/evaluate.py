from __future__ import annotations

import json
import os
import sys

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.inspection import permutation_importance
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score, log_loss
from sklearn.model_selection import StratifiedKFold
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from core.config import SEGMENT_DICT
from services.xgb_service import XGBoostStrategyService
from src.train import build_rfm_dataset


def run_evaluation() -> None:
    models_dir = os.path.join(BASE_DIR, "models")
    os.makedirs(models_dir, exist_ok=True)

    rfm_df = build_rfm_dataset()
    feature_cols = ["Recency", "Frequency", "Monetary"]
    X = rfm_df[feature_cols].reset_index(drop=True)

    scaler = StandardScaler()
    X_scaled = scaler.fit_transform(X)
    kmeans = KMeans(n_clusters=3, random_state=42, n_init=10)
    y = pd.Series(XGBoostStrategyService._align_kmeans_labels(rfm_df, kmeans.fit_predict(X_scaled)))

    skf = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    fold_metrics = []
    oof_preds = np.zeros(len(X), dtype=int)

    for fold, (train_idx, val_idx) in enumerate(skf.split(X, y), start=1):
        X_train, y_train = X.iloc[train_idx], y.iloc[train_idx]
        X_val, y_val = X.iloc[val_idx], y.iloc[val_idx]

        clf = XGBClassifier(
            n_estimators=100,
            max_depth=6,
            learning_rate=0.3,
            objective="multi:softprob",
            random_state=42,
            eval_metric="mlogloss",
        )
        clf.fit(X_train, y_train)

        preds = clf.predict(X_val)
        probs = clf.predict_proba(X_val)
        oof_preds[val_idx] = preds

        fold_metrics.append(
            {
                "fold": fold,
                "accuracy_pct": round(accuracy_score(y_val, preds) * 100, 4),
                "macro_f1": round(f1_score(y_val, preds, average="macro"), 4),
                "log_loss": round(log_loss(y_val, probs), 4),
            }
        )

    final_clf = XGBClassifier(
        n_estimators=100,
        max_depth=6,
        learning_rate=0.3,
        objective="multi:softprob",
        random_state=42,
        eval_metric="mlogloss",
    )
    final_clf.fit(X, y)
    perm = permutation_importance(final_clf, X, y, n_repeats=15, random_state=42, scoring="f1_macro")

    perm_summary = {
        feature_cols[i]: {
            "importance_mean": round(float(perm.importances_mean[i]), 5),
            "importance_std": round(float(perm.importances_std[i]), 5),
        }
        for i in range(len(feature_cols))
    }

    target_names = [SEGMENT_DICT[i] for i in range(3)]
    report = {
        "dataset_customers": int(len(X)),
        "cv_strategy": "5-Fold Stratified Cross-Validation",
        "mean_accuracy_pct": round(float(np.mean([m["accuracy_pct"] for m in fold_metrics])), 4),
        "std_accuracy_pct": round(float(np.std([m["accuracy_pct"] for m in fold_metrics])), 4),
        "mean_macro_f1": round(float(np.mean([m["macro_f1"] for m in fold_metrics])), 4),
        "mean_log_loss": round(float(np.mean([m["log_loss"] for m in fold_metrics])), 4),
        "folds": fold_metrics,
        "confusion_matrix": confusion_matrix(y, oof_preds).tolist(),
        "classification_report": classification_report(y, oof_preds, target_names=target_names, output_dict=True),
        "permutation_importance": perm_summary,
    }

    report_path = os.path.join(models_dir, "evaluation_report.json")
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    print(f"5-Fold CV Mean Accuracy: {report['mean_accuracy_pct']}% | Macro F1: {report['mean_macro_f1']}")


if __name__ == "__main__":
    run_evaluation()