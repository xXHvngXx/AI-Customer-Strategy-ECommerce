from __future__ import annotations

import io
import json
import os

import pandas as pd
from fastapi import APIRouter, File, Form, Query, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse

from core.config import BASE_DIR
from services.cluster_3d import build_3d_cluster_analysis
from services.rfm_engine import rfm_engine
from services.roi_simulator import simulate_campaign_roi
from services.xgb_service import xgb_service
from services.xgb_tree_inspector import xgb_tree_inspector

router = APIRouter()


@router.get("/api/market-insights")
def api_market_insights():
    data = rfm_engine.get_market_insights()
    if not data:
        return JSONResponse(
            {"status": "error", "message": "Chưa tìm thấy dữ liệu thị trường hợp lệ"}, status_code=404
        )
    return JSONResponse(data)


@router.get("/api/model-diagnostics")
def api_model_diagnostics():
    if xgb_service.model is None:
        return JSONResponse({"status": "error", "message": "Model chưa được nạp"}, status_code=500)
    return JSONResponse(xgb_service.get_diagnostics())


@router.get("/api/customer/{customer_id}")
def api_lookup_customer(customer_id: int):
    rfm_df = rfm_engine.get_rfm_table(model=xgb_service.model, model_error=xgb_service.load_error)
    if rfm_df is None:
        return JSONResponse(
            {"status": "error", "message": rfm_engine.last_error or "Chưa có dữ liệu khách hàng"},
            status_code=404,
        )

    match = rfm_df[rfm_df["Customer ID"] == customer_id]
    if match.empty:
        sample_ids = rfm_df["Customer ID"].head(5).tolist()
        return JSONResponse(
            {
                "status": "not_found",
                "message": f"Không tìm thấy Customer ID {customer_id}. Ví dụ ID hợp lệ: {sample_ids}",
            },
            status_code=404,
        )

    row = match.iloc[0]
    return {
        "status": "ok",
        "customer_id": int(row["Customer ID"]),
        "recency": int(row["Recency"]),
        "frequency": int(row["Frequency"]),
        "monetary": float(row["Monetary"]),
        "country": row["Country"],
        "last_order": row["LastOrder"],
    }


@router.post("/api/cache/clear")
def api_clear_cache():
    rfm_engine.clear_cache()
    xgb_service.clear_lab_cache()
    xgb_tree_inspector.clear_cache()
    return {"status": "ok", "message": "Đã giải phóng cache dữ liệu thị trường và bảng RFM."}


@router.get("/api/xgb-lab-metrics")
def api_xgb_lab_metrics():
    if xgb_service.model is None:
        return JSONResponse({"status": "error", "message": "Chưa nạp được mô hình XGBoost"}, status_code=500)
    try:
        return JSONResponse(xgb_service.get_lab_metrics())
    except ValueError as exc:
        return JSONResponse({"status": "error", "message": str(exc)}, status_code=404)


@router.post("/api/xgb-sensitivity")
async def api_xgb_sensitivity(
    sweep_feature: str = Form("Recency"),
    recency: float = Form(30),
    frequency: float = Form(150),
    monetary: float = Form(3000),
):
    if xgb_service.model is None:
        return JSONResponse({"status": "error", "message": "Model chưa nạp"}, status_code=500)
    return xgb_service.run_sensitivity_sweep(sweep_feature, recency, frequency, monetary)


@router.get("/api/xgb-tree-insights")
def api_xgb_tree_insights():
    if xgb_service.model is None:
        return JSONResponse({"status": "error", "message": "Model chưa được nạp"}, status_code=500)
    try:
        return JSONResponse(xgb_tree_inspector.inspect_booster(xgb_service.model))
    except Exception as exc:
        return JSONResponse({"status": "error", "message": f"Lỗi giải phẫu cây XGBoost: {exc}"}, status_code=500)


@router.get("/api/xgb-cluster-3d")
def api_xgb_cluster_3d(sample_limit: int = Query(800, ge=100, le=5000)):
    if xgb_service.model is None:
        return JSONResponse({"status": "error", "message": "Model chưa được nạp"}, status_code=500)
    try:
        return JSONResponse(build_3d_cluster_analysis(sample_limit=sample_limit))
    except Exception as exc:
        return JSONResponse({"status": "error", "message": f"Lỗi phân tích cụm 3D: {exc}"}, status_code=500)


@router.post("/api/xgb-roi-simulate")
async def api_xgb_roi_simulate(
    recency: float = Form(...),
    frequency: float = Form(...),
    monetary: float = Form(...),
    campaign_cost: float = Form(15.0),
    discount_rate: float = Form(0.10),
    expected_freq_boost: float = Form(1.0),
    expected_monetary_boost: float = Form(120.0),
    recency_reset_days: float = Form(7.0),
):
    if xgb_service.model is None:
        return JSONResponse({"status": "error", "message": "Model chưa được nạp"}, status_code=500)
    if recency < 0 or frequency < 1 or monetary <= 0:
        return JSONResponse(
            {"status": "error", "message": "Giá trị RFM không hợp lệ (Recency >= 0, Frequency >= 1, Monetary > 0)."},
            status_code=400,
        )
    try:
        result = simulate_campaign_roi(
            recency=recency,
            frequency=frequency,
            monetary=monetary,
            campaign_cost=campaign_cost,
            discount_rate=discount_rate,
            expected_freq_boost=expected_freq_boost,
            expected_monetary_boost=expected_monetary_boost,
            recency_reset_days=recency_reset_days,
        )
        return JSONResponse({"status": "ok", **result})
    except Exception as exc:
        return JSONResponse({"status": "error", "message": f"Lỗi mô phỏng ROI: {exc}"}, status_code=500)


@router.get("/api/xgb-evaluation")
def api_xgb_evaluation():
    report_path = os.path.join(BASE_DIR, "models", "evaluation_report.json")
    if not os.path.exists(report_path):
        return JSONResponse(
            {
                "status": "not_ready",
                "message": "Chưa có báo cáo kiểm định. Hãy chạy lệnh: python src/evaluate.py",
            },
            status_code=404,
        )
    with open(report_path, "r", encoding="utf-8") as f:
        return JSONResponse({"status": "ok", "report": json.load(f)})


@router.post("/predict-single-json")
async def predict_single_json(
    recency: float = Form(...),
    frequency: float = Form(...),
    monetary: float = Form(...),
):
    if xgb_service.model is None:
        return JSONResponse({"error": "Chưa tải được mô hình AI!"}, status_code=500)

    if recency < 0 or frequency < 1 or monetary <= 0:
        return JSONResponse(
            {"error": "Giá trị RFM không hợp lệ (Recency >= 0, Frequency >= 1, Monetary > 0)."},
            status_code=400,
        )

    return xgb_service.predict_single(recency, frequency, monetary)


@router.get("/api/sample-batch-csv")
def download_sample_batch_csv():
    rfm_df = rfm_engine.get_rfm_table(model=xgb_service.model, model_error=xgb_service.load_error)
    if rfm_df is not None:
        sample = rfm_df[["Customer ID", "Recency", "Frequency", "Monetary"]].sample(
            min(20, len(rfm_df)), random_state=42
        )
    else:
        sample = pd.DataFrame({
            "Customer ID": [17850, 13047, 12583, 15100, 14688],
            "Recency": [2, 31, 4, 330, 7],
            "Frequency": [34, 10, 15, 3, 21],
            "Monetary": [5391.21, 3237.54, 7281.38, 876.00, 5630.87],
        })

    stream = io.StringIO()
    sample.to_csv(stream, index=False)
    return StreamingResponse(
        iter([stream.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=sample_rfm_customers.csv"},
    )


@router.post("/predict-batch-json")
async def predict_batch_json(file: UploadFile = File(...)):
    if xgb_service.model is None:
        return JSONResponse({"status": "error", "message": "Chưa tải được mô hình AI!"}, status_code=500)

    try:
        contents = await file.read()
        result = xgb_service.predict_batch_csv(contents)
        return JSONResponse(result)
    except ValueError as exc:
        return JSONResponse({"status": "error", "message": str(exc)}, status_code=400)
    except Exception as exc:
        return JSONResponse({"status": "error", "message": f"Lỗi xử lý file: {exc}"}, status_code=400)