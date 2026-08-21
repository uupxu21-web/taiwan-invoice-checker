import re
from typing import Optional, Tuple

def normalize_invoice_number(raw_str: str) -> Optional[str]:
    """
    正規化發票號碼為 XX-12345678 格式
    """
    if not raw_str:
        return None
    cleaned = raw_str.strip().upper().replace(" ", "").replace("-", "")
    match = re.search(r"([A-Z]{2})([0-9]{8})", cleaned)
    if match:
        return f"{match.group(1)}-{match.group(2)}"
    return None

def validate_invoice_number(inv_num: str) -> bool:
    """
    驗證發票號碼是否符合 2碼大寫英文 + 8碼數字
    """
    if not inv_num:
        return False
    return bool(re.match(r"^[A-Z]{2}-\d{8}$", inv_num))

def validate_tax_id(tax_id: str) -> bool:
    """
    驗證台灣 8 碼營利事業統一編號邏輯
    乘數：[1, 2, 1, 2, 1, 2, 4, 1]
    """
    if not tax_id or not re.match(r"^\d{8}$", tax_id.strip()):
        return False
    
    digits = [int(c) for c in tax_id.strip()]
    multipliers = [1, 2, 1, 2, 1, 2, 4, 1]
    
    total = 0
    for d, m in zip(digits, multipliers):
        prod = d * m
        total += (prod // 10) + (prod % 10)
        
    if total % 10 == 0:
        return True
        
    # 第七位數為 7 的特殊情況
    if digits[6] == 7 and (total + 1) % 10 == 0:
        return True
        
    return False

def parse_roc_date(roc_str: str) -> Tuple[Optional[str], Optional[str]]:
    """
    解析民國日期 (例如: 1130520 或 113/05/20) 為 (西元日期 YYYY-MM-DD, 民國日期 113年05月20日)
    """
    if not roc_str:
        return None, None
    digits = re.sub(r"\D", "", roc_str)
    if len(digits) == 7:
        roc_year = int(digits[:3])
        ad_year = roc_year + 1911
        month = digits[3:5]
        day = digits[5:7]
        return f"{ad_year}-{month}-{day}", f"民國{roc_year}年{month}月{day}日"
    elif len(digits) == 6: # 2碼民國年如 990520
        roc_year = int(digits[:2])
        ad_year = roc_year + 1911
        month = digits[2:4]
        day = digits[4:6]
        return f"{ad_year}-{month}-{day}", f"民國{roc_year}年{month}月{day}日"
    return None, None
