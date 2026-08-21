// 統一發票 8 模 × 4 聯 (即拍即顯 + 單獨補拍 + 重設全新批次 + 檢查確認總表)
let currentSheetId = 1; // 當前操作聯次 (1~4 聯)
let activeMoldSlot = null; // 當前正在單獨拍攝/補拍的特定模 (0~7)
let isSingleRetakeMode = false; // 是否處於「單獨補拍模式」
let mediaStream = null;

// 資料結構：4 聯，每聯 8 模 (索引 0~7 代表模 1~8)
let sheetsData = {
    1: new Array(8).fill(null),
    2: new Array(8).fill(null),
    3: new Array(8).fill(null),
    4: new Array(8).fill(null)
};

let comparisonReport = null;

document.addEventListener('DOMContentLoaded', () => {
    initSheetTabs();
    updateUI();

    const btnOpenContinuousCamera = document.getElementById('btnOpenContinuousCamera');
    const btnCloseCamera = document.getElementById('btnCloseCamera');
    const btnCaptureSnap = document.getElementById('btnCaptureSnap');
    const btnClearCurrentSheet = document.getElementById('btnClearCurrentSheet');
    const btnStartCompare = document.getElementById('btnStartCompare');
    const btnResetAllBatch = document.getElementById('btnResetAllBatch');
    const btnHeaderResetAll = document.getElementById('btnHeaderResetAll');
    const btnExportCsv = document.getElementById('btnExportCsv');
    const btnCloseImageModal = document.getElementById('btnCloseImageModal');
    const imageModal = document.getElementById('imageModal');

    // 開啟連拍鏡頭
    btnOpenContinuousCamera.addEventListener('click', () => {
        isSingleRetakeMode = false;
        activeMoldSlot = null;
        openContinuousCamera();
    });

    // 關閉相機
    btnCloseCamera.addEventListener('click', () => {
        closeContinuousCamera();
    });

    // 快門拍照
    btnCaptureSnap.addEventListener('click', () => {
        captureContinuousSnap();
    });

    // 清空當前聯
    btnClearCurrentSheet.addEventListener('click', () => {
        if (confirm(`確定要清空【第 ${currentSheetId} 聯】的所有 8 模照片嗎？`)) {
            sheetsData[currentSheetId].forEach(item => {
                if (item && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
            });
            sheetsData[currentSheetId] = new Array(8).fill(null);
            activeMoldSlot = null;
            updateUI();
            recomputeAndRenderReports();
        }
    });

    // 🔄 重設清空全部，開始全新批次
    btnResetAllBatch.addEventListener('click', resetAllBatches);
    btnHeaderResetAll.addEventListener('click', resetAllBatches);

    // 執行檢查確認
    btnStartCompare.addEventListener('click', () => {
        document.getElementById('resultSection').classList.remove('hidden');
        document.getElementById('resultSection').scrollIntoView({ behavior: 'smooth' });
        recomputeAndRenderReports();
    });

    // 匯出檢查確認表
    btnExportCsv.addEventListener('click', () => {
        exportToCSV();
    });

    // 關閉放大圖片 Modal
    btnCloseImageModal.addEventListener('click', () => { imageModal.classList.add('hidden'); });
    imageModal.addEventListener('click', (e) => { if (e.target === imageModal) imageModal.classList.add('hidden'); });
});

// 🔄 重置清空所有發票，開始全新批次
function resetAllBatches() {
    if (confirm('確定要清空所有 4 聯 8 模（共 32 張）並重新開始拍攝全新批次嗎？')) {
        for (let s = 1; s <= 4; s++) {
            sheetsData[s].forEach(item => {
                if (item && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
            });
        }
        sheetsData = {
            1: new Array(8).fill(null),
            2: new Array(8).fill(null),
            3: new Array(8).fill(null),
            4: new Array(8).fill(null)
        };
        currentSheetId = 1;
        activeMoldSlot = null;
        isSingleRetakeMode = false;
        comparisonReport = null;

        document.getElementById('resultSection').classList.add('hidden');
        document.getElementById('realtimeAlertBanner').classList.add('hidden');
        
        updateUI();
        alert('✨ 已清空所有發票，隨時可開始拍攝全新批次！');
    }
}

// 初始化 1~4 聯切換 Tab
function initSheetTabs() {
    const grid = document.getElementById('sheetTabGrid');
    grid.innerHTML = '';

    for (let i = 1; i <= 4; i++) {
        const btn = document.createElement('button');
        btn.id = `sheetTab_${i}`;
        btn.className = `p-2.5 rounded-xl border text-xs font-bold transition flex flex-col items-center justify-center space-y-0.5 ${
            i === currentSheetId 
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' 
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
        }`;
        
        btn.innerHTML = `
            <span>第 ${i} 聯</span>
            <span id="sheetBadge_${i}" class="text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                i === currentSheetId ? 'bg-indigo-800 text-yellow-300' : 'bg-slate-200 text-slate-600'
            }">0/8</span>
        `;
        
        btn.addEventListener('click', () => {
            currentSheetId = i;
            activeMoldSlot = null;
            updateUI();
        });

        grid.appendChild(btn);
    }
}

// 尋找當前聯次下一個未拍攝的模 (0~7)
function getNextUnfilledMoldIndex(sheetId) {
    const arr = sheetsData[sheetId];
    for (let idx = 0; idx < 8; idx++) {
        if (!arr[idx]) return idx;
    }
    return -1;
}

// 啟動全螢幕鏡頭
async function openContinuousCamera() {
    const cameraModal = document.getElementById('cameraModal');
    const video = document.getElementById('cameraVideo');

    try {
        const constraints = {
            video: {
                facingMode: { ideal: "environment" },
                width: { ideal: 1920, min: 1280 },
                height: { ideal: 1080, min: 720 }
            },
            audio: false
        };

        mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
        video.srcObject = mediaStream;
        video.setAttribute('playsinline', 'true');
        video.setAttribute('muted', 'true');
        await video.play();
        cameraModal.classList.remove('hidden');
        updateCameraHUD();
    } catch (err) {
        alert("無法啟動相機鏡頭，請確認相機權限：" + err.message);
    }
}

function closeContinuousCamera() {
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => track.stop());
        mediaStream = null;
    }
    document.getElementById('cameraModal').classList.add('hidden');
    isSingleRetakeMode = false;
    activeMoldSlot = null;
    updateUI();
    recomputeAndRenderReports();
}

// 更新相機 HUD 提示
function updateCameraHUD() {
    let targetMoldIdx = activeMoldSlot;
    if (targetMoldIdx === null) {
        targetMoldIdx = getNextUnfilledMoldIndex(currentSheetId);
    }

    const hudTargetLabel = document.getElementById('hudTargetLabel');
    const hudShutterBtnLabel = document.getElementById('hudShutterBtnLabel');
    const hudSnapHint = document.getElementById('hudSnapHint');

    if (isSingleRetakeMode) {
        const moldNum = (activeMoldSlot !== null ? activeMoldSlot : 0) + 1;
        hudTargetLabel.textContent = `🎯 單獨補拍：第 ${currentSheetId} 聯 · 模 ${moldNum}`;
        hudShutterBtnLabel.textContent = `補拍【第 ${currentSheetId} 聯 · 模 ${moldNum}】`;
        hudSnapHint.textContent = `對準後按快門 ➜ 拍完即刻更新此張號碼`;
    } else if (targetMoldIdx !== -1) {
        const moldNum = targetMoldIdx + 1;
        hudTargetLabel.textContent = `🔴 連拍中：第 ${currentSheetId} 聯 · 模 ${moldNum} (${moldNum}/8)`;
        hudShutterBtnLabel.textContent = `拍攝【第 ${currentSheetId} 聯 · 模 ${moldNum}】`;
        hudSnapHint.textContent = `小框對準號碼按快門 ➜ 自動跳 模 ${moldNum < 8 ? moldNum + 1 : '下一聯'}`;
    } else {
        hudTargetLabel.textContent = `第 ${currentSheetId} 聯 8 模已全數拍滿！`;
        hudShutterBtnLabel.textContent = `切換至下一聯`;
        hudSnapHint.textContent = `🎉 當前聯已拍滿，點擊關閉相機查看檢查結果`;
    }
}

// 精準計算 object-cover 下螢幕小框映射到原始視訊幀的坐標並裁切
function getCroppedCanvasFromVideo(video, targetBox) {
    const vW = video.videoWidth;
    const vH = video.videoHeight;
    if (!vW || !vH) return null;

    const videoRect = video.getBoundingClientRect();
    const boxRect = targetBox.getBoundingClientRect();

    const videoRatio = vW / vH;
    const screenRatio = videoRect.width / videoRect.height;

    let renderedW, renderedH, offsetX = 0, offsetY = 0;

    if (screenRatio > videoRatio) {
        renderedW = videoRect.width;
        renderedH = videoRect.width / videoRatio;
        offsetY = (renderedH - videoRect.height) / 2;
    } else {
        renderedH = videoRect.height;
        renderedW = videoRect.height * videoRatio;
        offsetX = (renderedW - videoRect.width) / 2;
    }

    const scale = vW / renderedW;

    const screenBoxX = boxRect.left - videoRect.left + offsetX;
    const screenBoxY = boxRect.top - videoRect.top + offsetY;

    const padX = boxRect.width * 0.15;
    const padY = boxRect.height * 0.30;

    const rawCropX = (screenBoxX - padX) * scale;
    const rawCropY = (screenBoxY - padY) * scale;
    const rawCropW = (boxRect.width + padX * 2) * scale;
    const rawCropH = (boxRect.height + padY * 2) * scale;

    const cropX = Math.max(0, Math.min(vW - 10, rawCropX));
    const cropY = Math.max(0, Math.min(vH - 10, rawCropY));
    const cropW = Math.min(vW - cropX, Math.max(50, rawCropW));
    const cropH = Math.min(vH - cropY, Math.max(30, rawCropH));

    const canvas = document.createElement('canvas');
    canvas.width = cropW;
    canvas.height = cropH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

    return canvas;
}

// 快門拍照
function captureContinuousSnap() {
    const video = document.getElementById('cameraVideo');
    const targetBox = document.getElementById('targetBox');
    const shutterFlash = document.getElementById('shutterFlash');

    if (!video.videoWidth || !video.videoHeight) return;

    let targetMoldIdx = activeMoldSlot;
    if (targetMoldIdx === null) {
        targetMoldIdx = getNextUnfilledMoldIndex(currentSheetId);
    }

    if (!isSingleRetakeMode && targetMoldIdx === -1) {
        if (currentSheetId < 4) {
            currentSheetId++;
            activeMoldSlot = null;
            updateCameraHUD();
            updateUI();
            return;
        } else {
            alert('所有 4 聯 8 模（共 32 張）已全部拍滿！請關閉相機查看檢查確認表。');
            closeContinuousCamera();
            return;
        }
    }

    const moldNumber = targetMoldIdx + 1;
    const canvas = getCroppedCanvasFromVideo(video, targetBox);
    if (!canvas) return;

    if (navigator.vibrate) navigator.vibrate(40);
    shutterFlash.style.opacity = '0.75';
    setTimeout(() => { shutterFlash.style.opacity = '0'; }, 80);

    canvas.toBlob((blob) => {
        const fileName = `第${currentSheetId}聯_模${moldNumber}.jpg`;
        const file = new File([blob], fileName, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(blob);

        const newItem = {
            file: file,
            previewUrl: previewUrl,
            name: fileName,
            sheetId: currentSheetId,
            moldId: moldNumber,
            moldIndex: targetMoldIdx,
            status: 'recognizing',
            invoice_number: null,
            method: null
        };

        sheetsData[currentSheetId][targetMoldIdx] = newItem;

        triggerBackgroundRecognition(newItem);

        if (isSingleRetakeMode) {
            setTimeout(() => {
                closeContinuousCamera();
            }, 300);
        } else {
            activeMoldSlot = null;
            const nextIdx = getNextUnfilledMoldIndex(currentSheetId);
            if (nextIdx === -1 && currentSheetId < 4) {
                currentSheetId++;
                activeMoldSlot = null;
            }
            updateCameraHUD();
            updateUI();
        }
    }, 'image/jpeg', 0.95);
}

// 背景即時辨識與即時預比對 (即拍即顯 + 自動即時連動)
async function triggerBackgroundRecognition(item) {
    const formData = new FormData();
    formData.append('file', item.file);

    const pill = document.getElementById('hudLiveResultPill');

    try {
        const response = await fetch('/api/recognize_single', {
            method: 'POST',
            body: formData
        });

        if (response.ok) {
            const res = await response.json();
            if (res.success && res.invoice_number) {
                item.invoice_number = res.invoice_number;
                item.status = 'done';
                item.method = res.method;

                if (pill) {
                    pill.className = 'self-center text-xs font-bold px-3 py-1 rounded-full shadow bg-emerald-500 text-slate-950 animate-pulse';
                    pill.textContent = `✅ 模 ${item.moldId} 辨識成功：${res.invoice_number}`;
                    pill.classList.remove('hidden');
                }
            } else {
                item.invoice_number = null;
                item.status = 'error';
                if (pill) {
                    pill.className = 'self-center text-xs font-bold px-3 py-1 rounded-full shadow bg-rose-500 text-white';
                    pill.textContent = `⚠️ 模 ${item.moldId} 未辨識出號碼，可點補拍`;
                    pill.classList.remove('hidden');
                }
            }
        } else {
            item.status = 'error';
        }
    } catch (err) {
        item.status = 'error';
    }

    if (item.sheetId > 1 && item.invoice_number) {
        const sheet1Item = sheetsData[1][item.moldIndex];
        if (sheet1Item && sheet1Item.invoice_number) {
            if (sheet1Item.invoice_number !== item.invoice_number) {
                if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
                const alertBanner = document.getElementById('realtimeAlertBanner');
                const alertText = document.getElementById('realtimeAlertText');
                alertBanner.classList.remove('hidden');
                alertText.textContent = `【第 ${item.moldId} 模】第 ${item.sheetId} 聯號碼 (${item.invoice_number}) 與第 1 聯 (${sheet1Item.invoice_number}) 不一致！`;
            }
        }
    }

    updateUI();
    recomputeAndRenderReports();
}

// 更新主畫面狀態
function updateUI() {
    let recognizedCount = 0;
    let totalPhotos = 0;

    for (let s = 1; s <= 4; s++) {
        const items = sheetsData[s];
        const shotCount = items.filter(x => x !== null).length;
        totalPhotos += shotCount;
        recognizedCount += items.filter(x => x && x.invoice_number).length;

        const tabBtn = document.getElementById(`sheetTab_${s}`);
        const badge = document.getElementById(`sheetBadge_${s}`);

        if (tabBtn && badge) {
            if (s === currentSheetId) {
                tabBtn.className = 'p-2.5 rounded-xl border text-xs font-bold transition flex flex-col items-center justify-center space-y-0.5 bg-indigo-600 text-white border-indigo-600 shadow-sm';
                badge.className = 'text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-indigo-800 text-yellow-300 font-bold';
            } else if (shotCount === 8) {
                tabBtn.className = 'p-2.5 rounded-xl border text-xs font-bold transition flex flex-col items-center justify-center space-y-0.5 bg-emerald-50 text-emerald-800 border-emerald-300';
                badge.className = 'text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-emerald-600 text-white';
            } else {
                tabBtn.className = 'p-2.5 rounded-xl border text-xs font-bold transition flex flex-col items-center justify-center space-y-0.5 bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100';
                badge.className = 'text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-slate-200 text-slate-600';
            }
            badge.textContent = shotCount === 8 ? '8/8 ✓' : `${shotCount}/8`;
        }
    }

    document.getElementById('totalSummaryBadge').textContent = `已辨識 ${recognizedCount} / 32 張`;

    const curSheetItems = sheetsData[currentSheetId];
    const shotCount = curSheetItems.filter(x => x !== null).length;
    document.getElementById('currentSheetTitle').textContent = `【第 ${currentSheetId} 聯】`;
    document.getElementById('currentSheetCountBadge').textContent = `已拍 ${shotCount} / 8 模`;

    const nextMoldIdx = (activeMoldSlot !== null) ? activeMoldSlot : getNextUnfilledMoldIndex(currentSheetId);
    const btnCameraText = document.getElementById('btnCameraText');
    const currentMoldPrompt = document.getElementById('currentMoldPrompt');

    if (nextMoldIdx !== -1) {
        const targetMold = nextMoldIdx + 1;
        currentMoldPrompt.textContent = `準備拍 模 ${targetMold}`;
        btnCameraText.textContent = `📷 開啟號碼小框連拍 (接續拍 模 ${targetMold})`;
    } else {
        currentMoldPrompt.textContent = `8 模已全數拍滿`;
        btnCameraText.textContent = `📷 重新開啟相機檢查或重拍`;
    }

    // 8 個模組預覽卡槽
    const previewGrid = document.getElementById('currentSheetPreview');
    previewGrid.innerHTML = '';

    for (let mIdx = 0; mIdx < 8; mIdx++) {
        const item = curSheetItems[mIdx];
        const moldNum = mIdx + 1;
        const div = document.createElement('div');
        div.className = `relative aspect-[3/4] rounded-xl overflow-hidden border transition flex flex-col items-center justify-between p-1 ${
            item ? 'border-slate-300 bg-white shadow-xs' : 'border-dashed border-slate-300 bg-slate-50'
        }`;

        if (item) {
            let statusBadgeHtml = '';
            if (item.status === 'recognizing') {
                statusBadgeHtml = `<span class="bg-indigo-600 text-white text-[8px] px-1 rounded animate-pulse">⏳辨識中</span>`;
            } else if (item.invoice_number) {
                let isMatchS1 = true;
                if (currentSheetId > 1) {
                    const s1 = sheetsData[1][mIdx];
                    if (s1 && s1.invoice_number && s1.invoice_number !== item.invoice_number) {
                        isMatchS1 = false;
                    }
                }
                statusBadgeHtml = `<span class="${isMatchS1 ? 'bg-emerald-600' : 'bg-rose-600'} text-white text-[8px] px-1 rounded font-mono font-bold">${item.invoice_number}</span>`;
            } else {
                statusBadgeHtml = `<span class="bg-rose-500 text-white text-[8px] px-1 rounded">未辨識</span>`;
            }

            div.innerHTML = `
                <div class="relative w-full flex-1 rounded-lg overflow-hidden cursor-pointer" onclick="openImageModal('${item.previewUrl}', '第 ${currentSheetId} 聯 - 模 #${moldNum}')">
                    <img src="${item.previewUrl}" alt="模 ${moldNum}" class="w-full h-full object-cover">
                    <span class="absolute top-0.5 left-0.5 bg-black/70 text-white text-[8px] px-1 rounded font-mono">模${moldNum}</span>
                    <button onclick="event.stopPropagation(); retakeSinglePhoto(${currentSheetId}, ${mIdx})" class="absolute top-0.5 right-0.5 bg-blue-600 hover:bg-blue-700 text-white px-1 py-0.5 rounded text-[8px] font-bold shadow flex items-center" title="單獨補拍">
                        <i class="fa-solid fa-camera mr-0.5"></i>補拍
                    </button>
                </div>
                <div class="w-full text-center truncate mt-0.5">
                    ${statusBadgeHtml}
                </div>
            `;
        } else {
            div.innerHTML = `
                <button onclick="retakeSinglePhoto(${currentSheetId}, ${mIdx})" class="w-full h-full flex flex-col items-center justify-center p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50/50">
                    <i class="fa-solid fa-camera text-base mb-0.5 ${nextMoldIdx === mIdx ? 'text-indigo-600 animate-pulse' : ''}"></i>
                    <p class="text-[10px] font-bold">模 #${moldNum}</p>
                </button>
            `;
        }
        previewGrid.appendChild(div);
    }
}

// 🎯 單獨補拍特定聯、特定模的照片
function retakeSinglePhoto(sheetId, moldIndex) {
    currentSheetId = sheetId;
    activeMoldSlot = moldIndex;
    isSingleRetakeMode = true;
    openContinuousCamera();
}

// 即時重新計算並渲染檢查確認表
function recomputeAndRenderReports() {
    const moldsReports = [];
    let totalInvoices = 0;
    let failMoldsCount = 0;

    for (let mold = 1; mold <= 8; mold++) {
        const moldItems = [];
        for (let sheet = 1; sheet <= 4; sheet++) {
            const it = sheetsData[sheet][mold - 1];
            if (it) {
                moldItems.push({
                    sheet_id: sheet,
                    invoice_number: it.invoice_number,
                    success: !!it.invoice_number,
                    previewUrl: it.previewUrl,
                    method: it.method
                });
                totalInvoices++;
            }
        }

        if (moldItems.length === 0) continue;

        const numberMap = {};
        const unrecognized = [];
        moldItems.forEach(it => {
            if (it.invoice_number) {
                if (!numberMap[it.invoice_number]) numberMap[it.invoice_number] = [];
                numberMap[it.invoice_number].push(it);
            } else {
                unrecognized.push(it);
            }
        });

        const distinct = Object.keys(numberMap);
        const isValid = (distinct.length === 1 && unrecognized.length === 0);

        if (!isValid) failMoldsCount++;

        moldsReports.push({
            mold_id: mold,
            is_valid: isValid,
            status_label: isValid ? "✅ 檢查合格（4聯相同）" : "❌ 檢查錯誤（號碼不同）",
            main_number: distinct[0] || "無",
            message: isValid 
                ? `第 ${mold} 模檢查合格：4 聯號碼完全一致（${distinct[0]}）。`
                : `第 ${mold} 模檢查不合格！發現 ${distinct.length} 種不同號碼。`,
            items: moldItems
        });
    }

    if (moldsReports.length === 0) return;

    comparisonReport = {
        all_passed: (failMoldsCount === 0),
        total_molds: moldsReports.length,
        total_invoices: totalInvoices,
        fail_molds_count: failMoldsCount,
        molds: moldsReports
    };

    renderMultiMoldResults(comparisonReport);
}

// 渲染多模檢查確認表
function renderMultiMoldResults(data) {
    const summaryCard = document.getElementById('summaryCard');
    const statusIcon = document.getElementById('statusIcon');
    const statusTitle = document.getElementById('statusTitle');
    const statusDesc = document.getElementById('statusDesc');
    const moldResultCards = document.getElementById('moldResultCards');

    summaryCard.className = 'p-5 rounded-2xl shadow-md border text-white transition-all ';
    if (data.all_passed) {
        summaryCard.classList.add('bg-gradient-to-r', 'from-emerald-600', 'to-teal-600', 'border-emerald-500');
        statusIcon.innerHTML = '<i class="fa-solid fa-circle-check text-4xl"></i>';
        statusTitle.textContent = `✅ 全數模組檢查確認合格 (共 ${data.total_molds} 模)`;
        statusDesc.textContent = `太棒了！所有檢驗的 ${data.total_molds} 模（共 ${data.total_invoices} 張發票），每一模的 4 聯號碼皆完全相同一致！`;
    } else {
        summaryCard.classList.add('bg-gradient-to-r', 'from-rose-600', 'to-red-600', 'border-rose-500');
        statusIcon.innerHTML = '<i class="fa-solid fa-triangle-exclamation text-4xl"></i>';
        statusTitle.textContent = `❌ 發現 ${data.fail_molds_count} 模檢查確認不合格`;
        statusDesc.textContent = `請檢查以下標示紅色的模組！可點擊個別錯誤發票的「補拍」按鈕重新拍照。`;
    }

    moldResultCards.innerHTML = '';
    data.molds.forEach((mold) => {
        const card = document.createElement('div');
        const isPass = mold.is_valid;

        card.className = `bg-white p-4 rounded-2xl shadow-sm border ${isPass ? 'border-emerald-200 ring-1 ring-emerald-100' : 'border-rose-300 ring-1 ring-rose-200'} space-y-3`;

        let itemsThumbnailsHtml = '';
        mold.items.forEach((it, idx) => {
            const sheetNum = it.sheet_id;
            const previewUrl = it.previewUrl || '';
            const invNum = it.invoice_number || '未能辨識';
            const numMatch = (it.invoice_number && it.invoice_number === mold.main_number);

            itemsThumbnailsHtml += `
                <div class="p-2 bg-slate-50 rounded-xl border ${numMatch ? 'border-slate-200' : 'border-rose-300 bg-rose-50/50'} text-center space-y-1">
                    <div class="relative w-full aspect-square rounded-lg overflow-hidden border border-slate-200 cursor-pointer" onclick="openImageModal('${previewUrl}', '模 #${mold.mold_id} - 第 ${sheetNum} 聯')">
                        <img src="${previewUrl}" alt="聯" class="w-full h-full object-cover">
                        <span class="absolute bottom-1 left-1 bg-black/70 text-white text-[8px] px-1 rounded font-mono font-bold">第 ${sheetNum} 聯</span>
                    </div>
                    <p class="font-mono font-bold text-[11px] truncate ${numMatch ? 'text-slate-800' : 'text-rose-600'}">${invNum}</p>
                    <div class="flex items-center justify-center space-x-1">
                        <button onclick="retakeSinglePhoto(${sheetNum}, ${mold.mold_id - 1})" class="text-[10px] text-blue-600 hover:text-blue-800 font-bold bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                            <i class="fa-solid fa-camera mr-0.5"></i>補拍
                        </button>
                        <button onclick="editMoldInvoiceNumber(${mold.mold_id}, ${idx})" class="text-[10px] text-indigo-600 hover:underline">
                            <i class="fa-solid fa-pen"></i>
                        </button>
                    </div>
                </div>
            `;
        });

        card.innerHTML = `
            <div class="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div class="flex items-center space-x-2">
                    <span class="px-2.5 py-1 rounded-lg font-bold text-xs ${isPass ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}">
                        第 ${mold.mold_id} 模
                    </span>
                    <span class="font-mono font-bold text-sm text-slate-800">${mold.main_number !== '無' ? mold.main_number : '號碼不一致'}</span>
                </div>
                <span class="text-xs font-bold px-2 py-0.5 rounded-full ${isPass ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">
                    ${isPass ? '✅ 4聯完全相同' : '❌ 號碼不一致'}
                </span>
            </div>

            <p class="text-xs ${isPass ? 'text-slate-500' : 'text-rose-600 font-medium'}">${mold.message}</p>

            <div class="grid grid-cols-4 gap-2 pt-1">
                ${itemsThumbnailsHtml}
            </div>
        `;

        moldResultCards.appendChild(card);
    });
}

// 手動修改某模某聯的號碼
function editMoldInvoiceNumber(moldId, itemIdx) {
    if (!comparisonReport || !comparisonReport.molds) return;
    const mold = comparisonReport.molds.find(m => m.mold_id === moldId);
    if (!mold || !mold.items[itemIdx]) return;

    const item = mold.items[itemIdx];
    const current = item.invoice_number || '';
    const input = prompt(`請修正【第 ${moldId} 模】第 #${item.sheet_id} 聯發票號碼 (例如: TT-49351999):`, current);
    
    if (input !== null) {
        let cleaned = input.trim().toUpperCase().replace(/\s+/g, '');
        if (cleaned.length === 10 && !cleaned.includes('-')) {
            cleaned = cleaned.slice(0, 2) + '-' + cleaned.slice(2);
        }
        if (cleaned.length > 0) {
            item.invoice_number = cleaned;
            if (sheetsData[item.sheet_id] && sheetsData[item.sheet_id][moldId - 1]) {
                sheetsData[item.sheet_id][moldId - 1].invoice_number = cleaned;
            }
        } else {
            item.invoice_number = null;
        }

        updateUI();
        recomputeAndRenderReports();
    }
}

function openImageModal(imgSrc, title) {
    const modal = document.getElementById('imageModal');
    document.getElementById('modalImg').src = imgSrc;
    document.getElementById('modalInfo').textContent = title;
    modal.classList.remove('hidden');
}

function exportToCSV() {
    if (!comparisonReport || !comparisonReport.molds) {
        alert('尚無檢查確認資料可匯出！');
        return;
    }

    let csvContent = "\uFEFF模組編號,聯次,發票號碼,檢查確認結果\n";
    comparisonReport.molds.forEach(m => {
        m.items.forEach((it) => {
            csvContent += `${m.mold_id},第 ${it.sheet_id} 聯,"${it.invoice_number || '未辨識'}","${m.is_valid ? '合格' : '不合格'}"\n`;
        });
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `發票8模4聯檢查確認表_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}
