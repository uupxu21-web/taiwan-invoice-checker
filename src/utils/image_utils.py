import cv2
import numpy as np
from PIL import Image, ImageOps
import io
from typing import List, Tuple, Optional

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pass

def load_image_bytes(image_bytes: bytes) -> Optional[np.ndarray]:
    """
    從 bytes 載入影像，並自動依照手機 EXIF 旋轉標籤轉正為人類正常視角 (BGR 格式)
    """
    try:
        img_pil = Image.open(io.BytesIO(image_bytes))
        img_pil = ImageOps.exif_transpose(img_pil)
        if img_pil.mode != "RGB":
            img_pil = img_pil.convert("RGB")
        img_np = np.array(img_pil)
        img_bgr = cv2.cvtColor(img_np, cv2.COLOR_RGB2BGR)
        return img_bgr
    except Exception:
        try:
            nparr = np.frombuffer(image_bytes, np.uint8)
            return cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        except Exception:
            return None

def strip_all_colors_keep_black_boost_contrast(image: np.ndarray, color_thresh: int = 20, darkness_thresh: int = 140) -> np.ndarray:
    """
    【抽掉所有彩色底紋，只保留純黑墨水字體並增強對比】
    """
    if len(image.shape) == 3:
        b, g, r = cv2.split(image)
        colorness = np.maximum(np.maximum(r, g), b).astype(np.int16) - np.minimum(np.minimum(r, g), b).astype(np.int16)
        min_channel = np.minimum(np.minimum(r, g), b)
    else:
        min_channel = image
        colorness = np.zeros_like(image, dtype=np.int16)

    output = np.full(min_channel.shape, 255, dtype=np.uint8)
    black_mask = (colorness < color_thresh) & (min_channel < darkness_thresh)
    output[black_mask] = min_channel[black_mask]

    norm = cv2.normalize(output, None, alpha=0, beta=255, norm_type=cv2.NORM_MINMAX)
    clahe = cv2.createCLAHE(clipLimit=3.5, tileGridSize=(8, 8))
    boosted = clahe.apply(norm)

    return cv2.cvtColor(boosted, cv2.COLOR_GRAY2BGR)

def suppress_invoice_hatching_and_shading(image: np.ndarray) -> List[np.ndarray]:
    """
    專門濾除台灣統一發票號碼區的「高頻斜線/網點防偽底紋 (Hatching / Shading)」
    1. 雙邊濾波 (Bilateral Filter) 抹平高頻斜線紋理，同時保持文字邊緣完整
    2. 自適應對比增強 (CLAHE) 提高字體黑度與背景白度
    3. 伽瑪對比增強 + 雙邊濾波
    4. NLM 非局部均值去噪變體
    """
    if len(image.shape) == 3:
        b, g, r = cv2.split(image)
        min_ch = np.minimum(np.minimum(r, g), b)
    else:
        min_ch = image

    clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
    variants = []

    # 1. 雙邊濾波 (Bilateral) + CLAHE (實測對斜線底紋效果最佳)
    bilateral = cv2.bilateralFilter(min_ch, 9, 75, 75)
    enhanced_bi = clahe.apply(bilateral)
    variants.append(cv2.cvtColor(enhanced_bi, cv2.COLOR_GRAY2BGR))

    # 2. 伽瑪校正 + 雙邊濾波 + CLAHE (強化深黑字體)
    gamma = np.array(255 * (min_ch / 255.0) ** 1.3, dtype='uint8')
    bi_gamma = cv2.bilateralFilter(gamma, 9, 80, 80)
    enhanced_gamma = clahe.apply(bi_gamma)
    variants.append(cv2.cvtColor(enhanced_gamma, cv2.COLOR_GRAY2BGR))

    # 3. Fast Non-Local Means (NLM) 去噪 + CLAHE (專剋微細網點)
    nlm = cv2.fastNlMeansDenoising(min_ch, None, 10, 7, 21)
    enhanced_nlm = clahe.apply(nlm)
    variants.append(cv2.cvtColor(enhanced_nlm, cv2.COLOR_GRAY2BGR))

    # 4. 全彩抽離純黑增強版
    variants.append(strip_all_colors_keep_black_boost_contrast(image))

    return variants
