import re
import cv2
import numpy as np
from typing import Dict, Any, Optional, List
from src.utils.validator import normalize_invoice_number, parse_roc_date

class OCREngine:
    def __init__(self):
        self._init_ocr()
        
    def _init_ocr(self):
        self.engine_type = "none"
        
        # 1. 優先嘗試 RapidOCR (PaddleOCR ONNX 高速高精準模型，開啟 360 度方向自動轉正)
        try:
            from rapidocr_onnxruntime import RapidOCR
            self.rapid_ocr = RapidOCR(params={'use_angle_cls': True})
            self.engine_type = "rapidocr"
            return
        except Exception:
            pass

        # 2. 嘗試 easyocr
        try:
            import easyocr
            self.easy_reader = easyocr.Reader(['ch_tra', 'en'], gpu=False)
            self.engine_type = "easyocr"
            return
        except Exception:
            pass
            
        # 3. 嘗試 pytesseract
        try:
            import pytesseract
            self.tess_reader = pytesseract
            self.engine_type = "tesseract"
            return
        except Exception:
            pass

    def extract_text(self, image: np.ndarray) -> str:
        """
        執行 OCR 取得文字字串
        """
        if self.engine_type == "rapidocr":
            try:
                ocr_result, _ = self.rapid_ocr(image)
                if ocr_result:
                    texts = [line[1] for line in ocr_result]
                    return "\n".join(texts)
            except Exception:
                return ""
        elif self.engine_type == "easyocr":
            try:
                results = self.easy_reader.readtext(image, detail=0)
                return "\n".join(results)
            except Exception:
                return ""
        elif self.engine_type == "tesseract":
            try:
                return self.tess_reader.image_to_string(image, lang="chi_tra+eng")
            except Exception:
                return ""
        return ""

    def parse_invoice_text(self, text: str) -> Optional[Dict[str, Any]]:
        """
        從 OCR 識別字串中正規表示式匹配發票號碼與欄位
        """
        if not text:
            return None
            
        # 1. 尋找發票號碼 (2 碼英文 + 8 碼數字，容忍空格、換行、連字號或底紋分隔)
        inv_matches = re.findall(r"([A-Z]{2})[\s\-－—_:\n]*([0-9]{8})", text.upper())
        inv_number = None
        if inv_matches:
            inv_number = f"{inv_matches[0][0]}-{inv_matches[0][1]}"
        else:
            # 跨行或底紋方框分離的情況：尋找獨立字軌 (如 TT) 與 8 碼號碼 (如 49351999)
            tracks = re.findall(r"\b([A-Z]{2})\b", text.upper())
            numbers = re.findall(r"\b([0-9]{8})\b", text)
            if tracks and numbers:
                inv_number = f"{tracks[0]}-{numbers[0]}"
            
        # 2. 尋找開立日期 (民國或西元)
        date_match = re.search(r"(1\d{2}|\d{4})[./年\-_](0[1-9]|1[0-2])[./月\-_](0[1-9]|[12]\d|3[01])", text)
        ad_date = None
        roc_date = None
        if date_match:
            year, month, day = date_match.groups()
            if len(year) <= 3:
                ad_date, roc_date = parse_roc_date(f"{year}{month}{day}")
            else:
                ad_date = f"{year}-{month}-{day}"
                roc_date = f"民國{int(year)-1911}年{month}月{day}日"

        # 3. 尋找金額
        total_amount = None
        amount_matches = re.findall(r"(?:總計|總額|合計|金額|TOTAL|應付)[\s:：]*[NT\$]*\s*([0-9,]+)", text, re.IGNORECASE)
        if amount_matches:
            try:
                total_amount = int(amount_matches[0].replace(",", ""))
            except Exception:
                pass
                
        # 4. 尋找統編 (8碼數字)
        tax_id_matches = re.findall(r"(?:統編|統一編號|買方|賣方)[\s:：]*([0-9]{8})", text)
        tax_id = tax_id_matches[0] if tax_id_matches else None
        
        if inv_number:
            return {
                "invoice_number": inv_number,
                "date": ad_date,
                "roc_date": roc_date,
                "total_amount": total_amount,
                "buyer_tax_id": tax_id,
                "source": f"ocr_{self.engine_type}",
                "raw_text": text
            }
            
        return None

    def recognize(self, image: np.ndarray) -> Optional[Dict[str, Any]]:
        text = self.extract_text(image)
        return self.parse_invoice_text(text)
