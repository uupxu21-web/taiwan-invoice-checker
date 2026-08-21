import numpy as np
import cv2
from typing import Dict, Any, Optional
from src.core.qr_scanner import scan_qr_and_barcodes
from src.core.ocr_engine import OCREngine
from src.utils.image_utils import load_image_bytes, suppress_invoice_hatching_and_shading

class InvoiceRecognizer:
    def __init__(self):
        self.ocr_engine = OCREngine()
        
    def recognize_bytes(self, image_bytes: bytes, filename: str = "") -> Dict[str, Any]:
        img = load_image_bytes(image_bytes)
        if img is None:
            return {
                "success": False,
                "filename": filename,
                "error": "無法解碼影像檔案，請確認格式"
            }
            
        return self.recognize_image(img, filename)
        
    def recognize_image(self, image: np.ndarray, filename: str = "") -> Dict[str, Any]:
        """
        雙邊濾波防偽底紋抹平 + CLAHE 極速辨識流程：
        1. QR Code / 條碼秒級解析 (15ms)
        2. 雙邊濾波 + CLAHE 濾除斜線底紋 (優先辨識)
        3. 多種底紋濾除變體 (Bilateral, NLM, 抽色)
        4. 多角度旋轉備援 (90, 180, 270 度)
        5. 原圖 OCR 備援
        """
        # 1. 優先嘗試 QR Code / Barcode (電子發票秒級解析)
        qr_results = scan_qr_and_barcodes(image)
        for res in qr_results:
            if res.get("invoice_number"):
                return {
                    "success": True,
                    "filename": filename,
                    "invoice_number": res["invoice_number"],
                    "date": res.get("date"),
                    "roc_date": res.get("roc_date"),
                    "total_amount": res.get("total_amount"),
                    "sales_amount": res.get("sales_amount"),
                    "buyer_tax_id": res.get("buyer_tax_id"),
                    "seller_tax_id": res.get("seller_tax_id"),
                    "random_code": res.get("random_code"),
                    "method": "QR Code (條碼解析)",
                    "raw_data": res.get("raw_text")
                }

        # 2. 濾除高頻斜線/網點底紋 (雙邊濾波 Bilateral + CLAHE)
        hatching_variants = suppress_invoice_hatching_and_shading(image)
        for idx, variant in enumerate(hatching_variants):
            ocr_res = self.ocr_engine.recognize(variant)
            if ocr_res and ocr_res.get("invoice_number"):
                method_names = ["雙邊濾波底紋消除", "伽瑪雙邊增黑", "NLM網點消除", "全彩抽離增黑"]
                m_name = method_names[idx] if idx < len(method_names) else f"底紋濾除-{idx+1}"
                return {
                    "success": True,
                    "filename": filename,
                    "invoice_number": ocr_res["invoice_number"],
                    "date": ocr_res.get("date"),
                    "roc_date": ocr_res.get("roc_date"),
                    "total_amount": ocr_res.get("total_amount"),
                    "buyer_tax_id": ocr_res.get("buyer_tax_id"),
                    "method": f"OCR ({m_name})",
                    "raw_data": ocr_res.get("raw_text")
                }

        # 3. 嘗試上方號碼區 ROI 底紋濾除
        h, w = image.shape[:2]
        if h > 150:
            roi_top = image[0:int(h * 0.45), 0:w]
            for variant in suppress_invoice_hatching_and_shading(roi_top):
                ocr_res = self.ocr_engine.recognize(variant)
                if ocr_res and ocr_res.get("invoice_number"):
                    return {
                        "success": True,
                        "filename": filename,
                        "invoice_number": ocr_res["invoice_number"],
                        "date": ocr_res.get("date"),
                        "roc_date": ocr_res.get("roc_date"),
                        "total_amount": ocr_res.get("total_amount"),
                        "buyer_tax_id": ocr_res.get("buyer_tax_id"),
                        "method": "OCR (號碼區底紋濾除)",
                        "raw_data": ocr_res.get("raw_text")
                    }

        # 4. 旋轉轉正備援 (90, 180, 270 度)
        for rot in [cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_180, cv2.ROTATE_90_COUNTERCLOCKWISE]:
            rot_img = cv2.rotate(image, rot)
            for variant in suppress_invoice_hatching_and_shading(rot_img):
                ocr_rot = self.ocr_engine.recognize(variant)
                if ocr_rot and ocr_rot.get("invoice_number"):
                    return {
                        "success": True,
                        "filename": filename,
                        "invoice_number": ocr_rot["invoice_number"],
                        "date": ocr_rot.get("date"),
                        "roc_date": ocr_rot.get("roc_date"),
                        "total_amount": ocr_rot.get("total_amount"),
                        "buyer_tax_id": ocr_rot.get("buyer_tax_id"),
                        "method": "OCR (旋轉角度底紋辨識)",
                        "raw_data": ocr_rot.get("raw_text")
                    }

        # 5. 原圖原色 OCR 備援
        ocr_raw = self.ocr_engine.recognize(image)
        if ocr_raw and ocr_raw.get("invoice_number"):
            return {
                "success": True,
                "filename": filename,
                "invoice_number": ocr_raw["invoice_number"],
                "date": ocr_raw.get("date"),
                "roc_date": ocr_raw.get("roc_date"),
                "total_amount": ocr_raw.get("total_amount"),
                "buyer_tax_id": ocr_raw.get("buyer_tax_id"),
                "method": "OCR (原圖文字辨識)",
                "raw_data": ocr_raw.get("raw_text")
            }
            
        return {
            "success": False,
            "filename": filename,
            "error": "未能辨識出發票號碼（請確保拍攝清晰、發票字軌號碼清楚可見）"
        }
