import io
import os
import csv
import json
import asyncio
from concurrent.futures import ThreadPoolExecutor
from typing import List, Optional
from fastapi import FastAPI, File, Form, UploadFile, HTTPException
from fastapi.responses import HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from src.core.recognizer import InvoiceRecognizer
from src.core.comparator import InvoiceComparator

app = FastAPI(title="台灣統一發票 8 模 × 4 聯影像辨識與比對系統", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

os.makedirs("static", exist_ok=True)
app.mount("/static", StaticFiles(directory="static"), name="static")

recognizer = InvoiceRecognizer()
executor = ThreadPoolExecutor(max_workers=16)

@app.get("/", response_class=HTMLResponse)
async def get_index():
    with open("static/index.html", "r", encoding="utf-8") as f:
        return f.read()

@app.post("/api/recognize_single")
async def recognize_single_api(file: UploadFile = File(...)):
    """
    單張發票即時背景辨識
    """
    contents = await file.read()
    res = recognizer.recognize_bytes(contents, filename=file.filename)
    print(f"📸 [單張即時辨識] {file.filename} ➜ 辨識號碼: {res.get('invoice_number')} | 方式: {res.get('method')}")
    return res

@app.post("/api/compare_molds")
async def compare_molds_api(
    files: List[UploadFile] = File(...),
    mold_ids: str = Form(...)  # JSON string of mold IDs
):
    """
    接收 8 模 (最多 32 張) 發票影像，多核心並發辨識並依模組獨立驗證
    """
    if not files or len(files) == 0:
        raise HTTPException(status_code=400, detail="請上傳發票影像")
        
    try:
        mold_id_list = json.loads(mold_ids)
    except Exception:
        mold_id_list = [1] * len(files)
        
    loop = asyncio.get_event_loop()
    
    file_data = []
    for file in files:
        contents = await file.read()
        file_data.append((contents, file.filename))
        
    tasks = [
        loop.run_in_executor(executor, recognizer.recognize_bytes, contents, filename)
        for contents, filename in file_data
    ]
    recognition_results = await asyncio.gather(*tasks)
    
    # 依模組分組
    molds_dict = {}
    for idx, (res, m_id) in enumerate(zip(recognition_results, mold_id_list)):
        if m_id not in molds_dict:
            molds_dict[m_id] = []
        molds_dict[m_id].append({**res, "global_index": idx + 1})
        
    molds_data = []
    for m_id in sorted(molds_dict.keys()):
        molds_data.append({
            "mold_id": m_id,
            "items": molds_dict[m_id]
        })
        
    report = InvoiceComparator.compare_molds(molds_data)
    print(f"📊 [多模總體報告] 檢驗 {report.get('total_molds')} 模 | 結果: {report.get('status_label')}")
    return report

@app.post("/api/compare")
async def compare_invoices_api(files: List[UploadFile] = File(...)):
    """
    接收發票影像，相容舊版單組或批次比對
    """
    if not files or len(files) == 0:
        raise HTTPException(status_code=400, detail="請上傳發票影像")
        
    loop = asyncio.get_event_loop()
    
    file_data = []
    for file in files:
        contents = await file.read()
        file_data.append((contents, file.filename))
        
    tasks = [
        loop.run_in_executor(executor, recognizer.recognize_bytes, contents, filename)
        for contents, filename in file_data
    ]
    recognition_results = await asyncio.gather(*tasks)
    comparison_report = InvoiceComparator.compare_invoices(list(recognition_results))
    return comparison_report

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)
