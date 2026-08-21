from typing import List, Dict, Any
from collections import defaultdict

class InvoiceComparator:
    """
    發票多模 (8模 × 4張) 一致性比對引擎
    核心業務規則：
    - 每「模」固定有 4 張發票（例如存根聯、扣抵聯、收執聯、副聯）。
    - 每一模內的 4 張發票號碼必須【完全相同 (4張重複)】才算合格 (Pass)！
    - 若同一模內有任一張號碼不同或無法辨識，該模即判定為【錯誤 (Fail)】！
    - 支援最多 8 模（共 32 張發票）的獨立檢驗與總體報表匯總。
    """
    
    @staticmethod
    def verify_single_mold(items: List[Dict[str, Any]], mold_id: int = 1) -> Dict[str, Any]:
        """
        檢驗單一模 (4張) 的號碼一致性
        """
        total = len(items)
        number_map = defaultdict(list)
        unrecognized = []
        
        for idx, inv in enumerate(items):
            num = inv.get("invoice_number")
            item_data = {**inv, "index_in_mold": idx + 1}
            if num and inv.get("success", True):
                number_map[num].append(item_data)
            else:
                unrecognized.append(item_data)
                
        distinct_numbers = list(number_map.keys())
        
        # 嚴格規則：該模內的發票必須全部相同，且數量等於上傳數（理想為4張）
        if len(distinct_numbers) == 1 and len(unrecognized) == 0:
            is_valid = True
            status = "pass"
            status_label = "✅ 比對正確（4張號碼完全一致）"
            main_number = distinct_numbers[0]
            message = f"第 {mold_id} 模比對合格：{total} 張發票號碼全數相同（{main_number}）。"
        else:
            is_valid = False
            status = "fail"
            status_label = "❌ 比對錯誤（號碼不一致）"
            main_number = distinct_numbers[0] if distinct_numbers else "無"
            
            issues = []
            if len(distinct_numbers) > 1:
                issues.append(f"出現 {len(distinct_numbers)} 種不同號碼 ({'、'.join(distinct_numbers)})")
            if unrecognized:
                issues.append(f"有 {len(unrecognized)} 張未辨識")
                
            message = f"第 {mold_id} 模比對不合格！{'；'.join(issues)}。"
            
        return {
            "mold_id": mold_id,
            "is_valid": is_valid,
            "status": status,
            "status_label": status_label,
            "main_number": main_number,
            "message": message,
            "total_count": total,
            "distinct_count": len(distinct_numbers),
            "unrecognized_count": len(unrecognized),
            "items": items
        }

    @staticmethod
    def compare_molds(molds_data: List[Dict[str, Any]]) -> Dict[str, Any]:
        """
        比對多模 (最多 8 模) 數據
        Args:
            molds_data: [ { "mold_id": 1, "items": [...] }, { "mold_id": 2, "items": [...] } ]
        """
        mold_reports = []
        total_invoices = 0
        total_pass_molds = 0
        total_fail_molds = 0
        
        for m in molds_data:
            mold_id = m.get("mold_id", 1)
            items = m.get("items", [])
            if not items:
                continue
            rep = InvoiceComparator.verify_single_mold(items, mold_id)
            mold_reports.append(rep)
            total_invoices += len(items)
            if rep["is_valid"]:
                total_pass_molds += 1
            else:
                total_fail_molds += 1
                
        all_passed = (total_fail_molds == 0 and len(mold_reports) > 0)
        
        return {
            "all_passed": all_passed,
            "status_label": "✅ 全數模組比對正確" if all_passed else f"⚠️ 發現 {total_fail_molds} 模比對錯誤",
            "total_molds": len(mold_reports),
            "total_invoices": total_invoices,
            "pass_molds_count": total_pass_molds,
            "fail_molds_count": total_fail_molds,
            "molds": mold_reports
        }

    @staticmethod
    def compare_invoices(invoice_list: List[Dict[str, Any]]) -> Dict[str, Any]:
        """
        單模或自動每 4 張分模比對相容介面
        """
        total = len(invoice_list)
        if total <= 4:
            # 單模檢驗
            rep = InvoiceComparator.verify_single_mold(invoice_list, mold_id=1)
            return {
                "all_passed": rep["is_valid"],
                "status": "match_success" if rep["is_valid"] else "match_error",
                "status_label": rep["status_label"],
                "message": rep["message"],
                "is_valid": rep["is_valid"],
                "total_count": total,
                "items": invoice_list,
                "molds": [rep]
            }
        else:
            # 超過 4 張，自動每 4 張切分為一模
            molds = []
            for i in range(0, total, 4):
                chunk = invoice_list[i:i+4]
                mold_num = (i // 4) + 1
                molds.append({"mold_id": mold_num, "items": chunk})
            return InvoiceComparator.compare_molds(molds)
