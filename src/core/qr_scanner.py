import re
import cv2
import numpy as np
from typing import Dict, Any, Optional, List
from src.utils.validator import normalize_invoice_number, parse_roc_date

def parse_taiwan_invoice_qr(raw_text: str) -> Optional[Dict[str, Any]]:
    """
    解析台灣電子發票標準左側 QR Code (77字元格式) 或條碼
    """
    if not raw_text:
        return None
        
    raw_text = raw_text.strip()
    
    # 格式 1: 標準 77 字元發票 QR Code
    match_std = re.match(r"^([A-Z]{2}\d{8})(\d{7})(\d{4})", raw_text)
    if match_std:
        inv_num_raw = match_std.group(1)
        roc_date_raw = match_std.group(2)
        random_code = match_std.group(3)
        
        sales_amount = None
        total_amount = None
        buyer_tax_id = ""
        seller_tax_id = ""
        
        if len(raw_text) >= 29:
            try:
                sales_amount = int(raw_text[21:29], 16)
            except Exception:
                pass
        if len(raw_text) >= 37:
            try:
                total_amount = int(raw_text[29:37], 16)
            except Exception:
                pass
        if len(raw_text) >= 45:
            buyer_tax_id = raw_text[37:45]
            if buyer_tax_id == "00000000":
                buyer_tax_id = "無統編"
        if len(raw_text) >= 53:
            seller_tax_id = raw_text[45:53]
            
        ad_date, roc_date = parse_roc_date(roc_date_raw)
        norm_inv = normalize_invoice_number(inv_num_raw)
        
        return {
            "invoice_number": norm_inv,
            "raw_invoice_number": inv_num_raw,
            "date": ad_date,
            "roc_date": roc_date,
            "random_code": random_code,
            "sales_amount": sales_amount,
            "total_amount": total_amount,
            "buyer_tax_id": buyer_tax_id,
            "seller_tax_id": seller_tax_id,
            "source": "qr_code_standard",
            "raw_text": raw_text
        }
        
    # 格式 2: Code 39 一維條碼
    if len(raw_text) >= 19:
        m_bc = re.search(r"(\d{5})([A-Z]{2}\d{8})(\d{4})", raw_text)
        if m_bc:
            inv_num_raw = m_bc.group(2)
            random_code = m_bc.group(3)
            norm_inv = normalize_invoice_number(inv_num_raw)
            return {
                "invoice_number": norm_inv,
                "raw_invoice_number": inv_num_raw,
                "random_code": random_code,
                "source": "barcode_code39",
                "raw_text": raw_text
            }
        
    # 格式 3: 任何包含發票號碼的文字
    norm_inv = normalize_invoice_number(raw_text)
    if norm_inv:
        return {
            "invoice_number": norm_inv,
            "source": "barcode_text",
            "raw_text": raw_text
        }
        
    return None

def scan_qr_and_barcodes(image: np.ndarray) -> List[Dict[str, Any]]:
    """
    極速條碼解析 (15ms 內完成，無 QR 碼時秒級略過避免拖慢速度)
    """
    results = []
    
    # 縮小尺寸以達到 15ms 極速掃描
    h, w = image.shape[:2]
    if max(h, w) > 1200:
        scale = 1200.0 / max(h, w)
        scan_img = cv2.resize(image, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    else:
        scan_img = image

    try:
        import zxingcpp
        zx_results = zxingcpp.read_barcodes(scan_img)
        for res in zx_results:
            if res.text:
                parsed = parse_taiwan_invoice_qr(res.text)
                if parsed and parsed.get("invoice_number"):
                    results.append(parsed)
        if results:
            return results
    except Exception:
        pass

    return results
