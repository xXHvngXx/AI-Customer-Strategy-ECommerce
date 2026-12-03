from __future__ import annotations

import os

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from core.config import BASE_DIR
from routers.api import router as api_router
from routers.pages import router as pages_router

app = FastAPI(
    title="AI Customer Strategy - Enterprise Web",
    description="Hệ thống phân cụm chiến lược khách hàng đa chiều ứng dụng XGBoost & RFM",
    version="2.1.0",
)

app.mount("/static", StaticFiles(directory=os.path.join(BASE_DIR, "static")), name="static")

app.include_router(pages_router)
app.include_router(api_router)