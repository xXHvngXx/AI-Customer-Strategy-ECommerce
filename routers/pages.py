from __future__ import annotations

import io
import os

import pandas as pd
from fastapi import APIRouter, File, Request, UploadFile
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates

from core.config import BASE_DIR, SEGMENT_DICT
from services.xgb_service import xgb_service

router = APIRouter()
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))


@router.get("/", response_class=HTMLResponse)
async def home(request: Request):
    return templates.TemplateResponse(request=request, name="index.html")


@router.get("/xgb-lab", response_class=HTMLResponse)
async def xgb_lab_page(request: Request):
    return templates.TemplateResponse(request=request, name="xgb_lab.html")


@router.post("/predict-batch", response_class=HTMLResponse)
async def predict_batch(request: Request, file: UploadFile = File(...)):
    if xgb_service.model is None:
        return templates.TemplateResponse(
            request=request,
            name="index.html",
            context={"batch_error": "Chưa tải được mô hình AI!"},
        )

    try:
        contents = await file.read()
        df = pd.read_csv(io.BytesIO(contents))

        required_cols = ["Recency", "Frequency", "Monetary"]
        if not all(col in df.columns for col in required_cols):
            return templates.TemplateResponse(
                request=request,
                name="index.html",
                context={"batch_error": "File CSV thiếu các cột: Recency, Frequency, Monetary"},
            )

        clean_input = df[required_cols].dropna()
        df = df.loc[clean_input.index].copy()
        predictions = xgb_service.model.predict(df[required_cols])
        df["Phân Khúc AI"] = [SEGMENT_DICT[int(p)] for p in predictions]
        summary = df["Phân Khúc AI"].value_counts().to_dict()

        return templates.TemplateResponse(
            request=request,
            name="index.html",
            context={
                "batch_success": True,
                "total_records": len(df),
                "summary": summary,
                "table_html": df.head(15).to_html(classes="table table-dark table-striped", index=False),
            },
        )
    except Exception as exc:
        return templates.TemplateResponse(
            request=request,
            name="index.html",
            context={"batch_error": f"Lỗi đọc file: {exc}"},
        )