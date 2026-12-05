let latestBatchCsvData = null;

function switchPage(event, pageId) {
    event.preventDefault(); 
    
    document.querySelectorAll('.page-section').forEach(page => {
        page.classList.remove('active-page');
    });
    
    document.querySelectorAll('.sidebar .nav-link').forEach(link => {
        link.classList.remove('active');
    });
    
    const targetPage = document.getElementById(pageId);
    if (targetPage) targetPage.classList.add('active-page');
    event.currentTarget.classList.add('active');
    
    if (pageId === 'dashboard-page') {
        const impEl = document.getElementById('featureImportanceChart');
        const segEl = document.getElementById('segmentDistributionChart');
        if (impEl) Plotly.Plots.resize(impEl);
        if (segEl) Plotly.Plots.resize(segEl);
    }

    if (pageId === 'globe-page') {
        loadMarketInsightsAndGlobe();
    } else {
        stopGlobeRotation();
    }

    if (pageId === 'settings-page') {
        loadModelDiagnostics();
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const tooltipTriggerList = document.querySelectorAll('[data-bs-toggle="tooltip"]');
    [...tooltipTriggerList].map(tooltipTriggerEl => new bootstrap.Tooltip(tooltipTriggerEl));

    renderFeatureImportanceChart({ Recency: 0.96, Frequency: 0.02, Monetary: 0.02 });
    fetchLiveNews();
    fetchExpertQuotes();
    loadModelDiagnostics();
});

function renderFeatureImportanceChart(importancesObj) {
    const chartEl = document.getElementById('featureImportanceChart');
    if (!chartEl) return;

    const labels = Object.keys(importancesObj);
    const rawValues = Object.values(importancesObj).map(Number);
    const sum = rawValues.reduce((a, b) => a + b, 0) || 1;
    const pctValues = rawValues.map(v => Number(((v / sum) * 100).toFixed(1)));

    const impData = [{
        x: labels,
        y: pctValues,
        text: pctValues.map(v => `${v}%`),
        textposition: 'auto',
        type: 'bar',
        marker: { color: ['#1f77b4', '#2ca02c', '#ff7f0e'] }
    }];
    const impLayout = {
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { color: '#f0f6fc' },
        yaxis: { range: [0, 108], ticksuffix: '%' },
        margin: { t: 20, b: 30, l: 48, r: 20 },
        height: 300
    };
    Plotly.newPlot(chartEl, impData, impLayout, { responsive: true });
}

function renderSegmentDistributionChart(segmentStats, errorMsg = null) {
    const chartEl = document.getElementById('segmentDistributionChart');
    if (!chartEl) return;

    if (!Array.isArray(segmentStats) || segmentStats.length === 0) {
        const msg = errorMsg || 'Chưa có dữ liệu phân khúc từ tệp Parquet.';
        chartEl.innerHTML = `<div class="d-flex align-items-center justify-content-center h-100 text-warning small text-center px-3">
            <i class="fa-solid fa-triangle-exclamation me-2"></i> ${escapeHtml(msg)}
        </div>`;
        return;
    }

    const totalCount = segmentStats.reduce((sum, s) => sum + (Number(s.count) || 0), 0);
    if (totalCount === 0) {
        chartEl.innerHTML = `<div class="d-flex align-items-center justify-content-center h-100 text-warning small text-center px-3">
            <i class="fa-solid fa-triangle-exclamation me-2"></i> Không có bản ghi khách hàng hợp lệ để vẽ biểu đồ.
        </div>`;
        return;
    }

    const colorMap = {
        0: '#1f77b4',
        1: '#d62728',
        2: '#2ca02c'
    };

    chartEl.innerHTML = '';
    const pieData = [{
        labels: segmentStats.map(s => `${s.name} (${Number(s.count).toLocaleString()})`),
        values: segmentStats.map(s => Number(s.count) || 0),
        type: 'pie',
        hole: 0.48,
        textinfo: 'percent',
        hovertemplate: '<b>%{label}</b><br>Tỷ trọng: %{percent}<extra></extra>',
        marker: {
            colors: segmentStats.map(s => colorMap[s.code] || '#8b949e')
        }
    }];
    const pieLayout = {
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { color: '#f0f6fc', size: 11.5 },
        margin: { t: 10, b: 55, l: 10, r: 10 },
        height: 300,
        showlegend: true,
        legend: { orientation: 'h', y: -0.22, x: 0.5, xanchor: 'center' }
    };
    Plotly.newPlot(chartEl, pieData, pieLayout, { responsive: true });
}

const sidebar = document.getElementById('sidebar');
const mainContent = document.getElementById('mainContent');
const toggleInside = document.getElementById('toggleSidebarInside');
const toggleOutside = document.getElementById('toggleSidebarOutside');

function toggleMenu() { 
    sidebar.classList.toggle('collapsed'); 
    mainContent.classList.toggle('expanded'); 
}
if (toggleInside) toggleInside.addEventListener('click', toggleMenu); 
if (toggleOutside) toggleOutside.addEventListener('click', toggleMenu);

function applyRfmPreset(r, f, m) {
    document.getElementById('recency').value = r;
    document.getElementById('frequency').value = f;
    document.getElementById('monetary').value = m;
    document.getElementById('lookupFeedback').innerHTML = `<span class="text-info">Đã nạp bộ thông số mô phỏng (R=${r}, F=${f}, M=$${m}).</span>`;
    document.getElementById('submitBtn')?.click();
}

async function lookupCustomerRFM() {
    const idInput = document.getElementById('lookupCustomerId');
    const feedback = document.getElementById('lookupFeedback');
    const cid = idInput?.value?.trim();
    if (!cid) {
        feedback.innerHTML = '<span class="text-warning">Vui lòng nhập mã Customer ID.</span>';
        return;
    }

    feedback.innerHTML = '<span class="text-info"><i class="fa-solid fa-spinner fa-spin"></i> Đang trích xuất dữ liệu từ Parquet...</span>';
    try {
        const res = await fetch(`/api/customer/${cid}`);
        const data = await res.json();
        if (!res.ok) {
            feedback.innerHTML = `<span class="text-danger">${escapeHtml(data.message || 'Không tìm thấy khách hàng.')}</span>`;
            return;
        }
        document.getElementById('recency').value = data.recency;
        document.getElementById('frequency').value = data.frequency;
        document.getElementById('monetary').value = data.monetary;
        feedback.innerHTML = `<span class="text-success"><i class="fa-solid fa-check"></i> KH #${data.customer_id} (${escapeHtml(data.country)} • Đơn gần nhất: ${escapeHtml(data.last_order)})</span>`;
        document.getElementById('submitBtn')?.click();
    } catch (err) {
        feedback.innerHTML = '<span class="text-danger">Lỗi kết nối API tra cứu.</span>';
    }
}

const crmForm = document.getElementById('crmForm');
if (crmForm) {
    const submitBtn = document.getElementById('submitBtn');
    const resultPlaceholder = document.getElementById('resultPlaceholder');
    const resultContent = document.getElementById('resultContent');
    const latencyBadge = document.getElementById('inferenceLatencyBadge');

    crmForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Đang phân tích...';
        resultPlaceholder.style.display = "none";
        resultContent.innerHTML = `
            <div class="d-flex align-items-center text-info animate-fade-in mt-3">
                <span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
                <strong>Đang truyền tín hiệu vào XGBoost Engine...</strong>
            </div>`;
        document.getElementById('radarChart').innerHTML = '';

        const rVal = parseFloat(document.getElementById('recency').value);
        const fVal = parseFloat(document.getElementById('frequency').value);
        const mVal = parseFloat(document.getElementById('monetary').value);

        const formData = new URLSearchParams();
        formData.append('recency', rVal);
        formData.append('frequency', fVal);
        formData.append('monetary', mVal);

        try {
            const response = await fetch('/predict-single-json', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: formData
            });
            const data = await response.json();

            if (response.ok) {
                if (latencyBadge && data.latency_ms !== undefined) {
                    latencyBadge.textContent = `Suy diễn: ${data.latency_ms}ms`;
                    latencyBadge.classList.remove('d-none');
                }

                const cardStyle = data.code === 2
                    ? 'background: linear-gradient(145deg, rgba(20, 83, 45, 0.45), rgba(15, 23, 42, 0.95)); border: 1px solid #22c55e; border-left: 5px solid #22c55e;'
                    : (data.code === 1
                        ? 'background: linear-gradient(145deg, rgba(127, 29, 29, 0.45), rgba(15, 23, 42, 0.95)); border: 1px solid #ef4444; border-left: 5px solid #ef4444;'
                        : 'background: linear-gradient(145deg, rgba(12, 74, 110, 0.45), rgba(15, 23, 42, 0.95)); border: 1px solid #38bdf8; border-left: 5px solid #38bdf8;');
                const titleColor = data.code === 2
                    ? '#4ade80'
                    : (data.code === 1 ? '#f87171' : '#38bdf8');
                const iconClass = data.code === 2
                    ? 'fa-crown'
                    : (data.code === 1 ? 'fa-triangle-exclamation' : 'fa-user-check');
                const confidenceHtml = data.confidence !== undefined
                    ? `<span class="badge bg-dark text-light border border-secondary ms-2" style="font-size: 13px;">Độ chắc chắn: ${data.confidence}%</span>`
                    : '';

                resultContent.innerHTML = `
                    <div class="p-3 rounded-3 animate-fade-in shadow-sm mt-2" style="${cardStyle}">
                        <h4 class="fw-bold mb-2 d-flex flex-wrap align-items-center" style="color: ${titleColor};">
                            <span><i class="fa-solid ${iconClass} me-1"></i> ${escapeHtml(data.segment)}</span>
                            ${confidenceHtml}
                        </h4>
                        <p class="mb-0" style="color: #e2e8f0; line-height: 1.6;">
                            <strong class="text-warning"><i class="fa-solid fa-chess-knight me-1"></i> Hành động đề xuất:</strong> ${escapeHtml(data.strategy)}
                        </p>
                    </div>
                `;

                const normalizedR = Array.isArray(data.radar_scores) ? data.radar_scores : [50, 50, 50];
                const radarData = [{
                    type: 'scatterpolar',
                    r: normalizedR,
                    theta: ['Độ mới (R)', 'Tần suất (F)', 'Chi tiêu (M)'],
                    fill: 'toself',
                    name: 'Điểm chuẩn hóa (0-100)',
                    marker: { color: data.code === 2 ? '#2ca02c' : (data.code === 1 ? '#d62728' : '#1f77b4') }
                }];
                const radarLayout = {
                    polar: {
                        radialaxis: { visible: true, range: [0, 100], color: '#6c757d' },
                        angularaxis: { color: '#f0f6fc' },
                        bgcolor: 'transparent'
                    },
                    paper_bgcolor: 'transparent',
                    plot_bgcolor: 'transparent',
                    font: { color: '#f0f6fc' },
                    margin: { t: 25, b: 25, l: 40, r: 40 },
                    height: 255,
                    showlegend: false
                };
                Plotly.newPlot('radarChart', radarData, radarLayout, { responsive: true });
            } else {
                resultContent.innerHTML = `<div class="alert alert-danger animate-fade-in">Lỗi: ${escapeHtml(data.error || 'Không thể dự đoán')}</div>`;
            }
        } catch (error) {
            resultContent.innerHTML = `<div class="alert alert-danger animate-fade-in"><i class="fa-solid fa-plug-circle-xmark"></i> Mất kết nối máy chủ AI!</div>`;
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="fa-solid fa-rocket"></i> Kết xuất Chiến lược AI';
        }
    });
}

async function processBatchFile(fileObj) {
    const submitBtn = document.getElementById('batchSubmitBtn');
    const quickBtn = document.getElementById('quickSampleBatchBtn');
    const resultDiv = document.getElementById('batchAjaxResult');
    const exportBtn = document.getElementById('exportBatchCsvBtn');

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Đang phân tích...';
    }
    if (quickBtn) {
        quickBtn.disabled = true;
        quickBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Đang nạp & phân tích...';
    }
    if (resultDiv) resultDiv.innerHTML = '';

    const formData = new FormData();
    formData.append('file', fileObj);

    try {
        const res = await fetch('/predict-batch-json', { method: 'POST', body: formData });
        const data = await res.json();

        if (!res.ok || data.status !== 'ok') {
            resultDiv.innerHTML = `<div class="alert alert-danger animate-fade-in"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(data.message || 'Lỗi xử lý tệp CSV.')}</div>`;
            if (exportBtn) exportBtn.classList.add('d-none');
            return;
        }

        latestBatchCsvData = data.csv_content;
        if (exportBtn) exportBtn.classList.remove('d-none');

        const colNames = {
            CustomerID: 'Mã Khách Hàng',
            'Customer ID': 'Mã Khách Hàng',
            Recency: 'Ngày Chưa Mua',
            Frequency: 'Số Lượt Mua',
            Monetary: 'Tổng Chi Tiêu ($)',
            Segment_Code: 'Mã Nhóm',
            Phan_Khuc_AI: 'Phân Nhóm Khách Hàng',
            Do_Tin_Cay: 'Độ Chắc Chắn (%)'
        };

        const summaryBadges = Object.entries(data.summary || {})
            .map(([k, v]) => {
                const badgeTone = String(k).includes('VIP') ? 'border-success text-success' : (String(k).includes('Ngủ') ? 'border-danger text-danger' : 'border-info text-info');
                return `<span class="badge bg-dark border ${badgeTone} me-2 px-3 py-2 fs-6">${escapeHtml(k)}: <strong>${v} khách</strong></span>`;
            })
            .join('');

        const headerHtml = data.columns.map(c => `<th class="py-2">${escapeHtml(colNames[c] || c)}</th>`).join('');
        const rowsHtml = data.preview_rows.map(row => {
            const cells = data.columns.map(col => {
                const val = row[col];
                if (col === 'Phan_Khuc_AI') {
                    const strVal = String(val);
                    const hexColor = strVal.includes('VIP')
                        ? '#4ade80'
                        : (strVal.includes('Ngủ') ? '#f87171' : '#38bdf8');
                    return `<td class="fw-bold" style="color: ${hexColor} !important;">${escapeHtml(val)}</td>`;
                }
                if (col === 'Monetary') {
                    const num = Number(val);
                    return `<td class="fw-semibold" style="color: #fbbf24 !important;">${isFinite(num) ? '$' + num.toLocaleString() : escapeHtml(val)}</td>`;
                }
                return `<td class="text-light">${escapeHtml(val)}</td>`;
            }).join('');
            return `<tr>${cells}</tr>`;
        }).join('');

        resultDiv.innerHTML = `
            <div class="p-3 rounded-3 mb-3 animate-fade-in" style="background: linear-gradient(145deg, rgba(20, 83, 45, 0.35), rgba(15, 23, 42, 0.9)); border: 1px solid #22c55e;">
                <div class="d-flex flex-wrap justify-content-between align-items-center mb-2 gap-2">
                    <h5 class="fw-bold text-success m-0"><i class="fa-solid fa-check-circle"></i> Đã phân loại xong ${data.total_records} khách hàng!</h5>
                    <span class="badge bg-dark border border-secondary text-light">Tốc độ xử lý: ${data.latency_ms}ms</span>
                </div>
                <div class="mt-2">${summaryBadges}</div>
            </div>
            <div class="table-responsive mt-3 rounded border border-secondary shadow-sm">
                <table class="table table-dark table-striped table-hover align-middle mb-0" style="font-size: 14px;">
                    <thead><tr class="border-secondary">${headerHtml}</tr></thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
        `;
    } catch (err) {
        resultDiv.innerHTML = `<div class="alert alert-danger animate-fade-in">Mất kết nối máy chủ khi phân tích danh sách.</div>`;
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="fa-solid fa-microchip"></i> Phân Tích Tệp Đã Chọn';
        }
        if (quickBtn) {
            quickBtn.disabled = false;
            quickBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> Chạy Thử Ngay Dữ Liệu Mẫu (20 KH)';
        }
    }
}

async function runQuickSampleBatch() {
    try {
        const sampleRes = await fetch('/api/sample-batch-csv');
        if (!sampleRes.ok) throw new Error('HTTP ' + sampleRes.status);
        const blob = await sampleRes.blob();
        const sampleFile = new File([blob], 'danh_sach_mau_20_khach_hang.csv', { type: 'text/csv' });
        await processBatchFile(sampleFile);
    } catch (err) {
        const resultDiv = document.getElementById('batchAjaxResult');
        if (resultDiv) {
            resultDiv.innerHTML = `<div class="alert alert-danger animate-fade-in">Không thể nạp tệp mẫu từ máy chủ.</div>`;
        }
    }
}

const batchCsvInput = document.getElementById('batchCsvFile');
if (batchCsvInput) {
    batchCsvInput.addEventListener('change', async function() {
        if (!this.files || !this.files.length) return;
        const selectedFile = this.files[0];
        await processBatchFile(selectedFile);
    });
}


async function submitSelectedBatchFile() {
    const fileInput = document.getElementById('batchCsvFile');
    const resultDiv = document.getElementById('batchAjaxResult');
    if (!fileInput || !fileInput.files || !fileInput.files.length) {
        if (resultDiv) {
            resultDiv.innerHTML = `<div class="alert alert-warning animate-fade-in"><i class="fa-solid fa-circle-info"></i> Vui lòng chọn một tệp <strong>.CSV</strong> trước hoặc bấm nút màu vàng để chạy thử dữ liệu mẫu.</div>`;
        }
        return;
    }
    await processBatchFile(fileInput.files[0]);
}




function exportBatchResultCsv() {
    if (!latestBatchCsvData) return;
    const blob = new Blob(['\uFEFF' + latestBatchCsvData], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ket_qua_phan_khuc_xgboost.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

async function fetchLiveNews() {
    const tickerContent = document.getElementById('newsTickerContent');
    if (!tickerContent) return;
    
    const fallbackNews = [
        { title: "Global e-commerce market expected to reach $8.1 trillion by 2026.", type: "HOT", color: "bg-danger" },
        { title: "AI application (XGBoost) in customer segmentation increases revenue by 35%.", type: "TECHNOLOGY", color: "bg-primary" },
        { title: "US Federal Reserve maintains interest rates, tech stocks react positively.", type: "ECONOMY", color: "bg-warning text-dark" },
        { title: "Global investment capital pours heavily into MLOps solution startups.", type: "FINANCE", color: "bg-success" }
    ];

    const renderHTML = (articles, isFallback = false) => {
        let htmlContent = '';
        articles.forEach((item, index) => {
            const badges = ['bg-danger', 'bg-primary', 'bg-warning text-dark', 'bg-success', 'bg-info text-dark'];
            const badgeClass = isFallback ? item.color : badges[index % badges.length];
            const typeText = isFallback ? item.type : "LATEST"; 
            
            htmlContent += `
                <span class="ticker-item" onclick="window.open('${item.link || '#'}', '_blank')">
                    <span class="badge ${badgeClass}">${typeText}</span> 
                    ${escapeHtml(item.title)}
                </span>
            `;
        });
        tickerContent.innerHTML = htmlContent;
    };

    const rssUrl = 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147'; 
    const apiEndpoint = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`;

    try {
        const response = await fetch(apiEndpoint);
        const data = await response.json();
        
        if (data.status === 'ok' && data.items.length > 0) {
            renderHTML(data.items.slice(0, 8)); 
        } else {
            renderHTML(fallbackNews, true);
        }
    } catch (error) {
        renderHTML(fallbackNews, true); 
    }
}

const GLOBE_SPEED = 10;
const GLOBE_FILL = 0.86;
const GLOBE_MIN_ZOOM = 0.6;
const GLOBE_MAX_ZOOM = 4;
const GLOBE_LABEL_FADE_MS = 400;
const GLOBE_LABEL_FONT_PX = 11;
const GLOBE_LABEL_FIT = 0.22;

const globeState = {
    inited: false, running: false, raf: null, last: null,
    container: null, canvas: null, ctx: null, tip: null, ro: null,
    proj: null, path: null, graticule: null,
    land: null, borders: null,
    countries: [],
    w: 0, h: 0, dpr: 1, base: 100,
    zoom: 1, zoomTarget: 1, lon: 10, lat: 20,
    labelAlpha: 0,
    countryLabels: [],
    dragging: false, dragX: 0, dragY: 0, resumeAt: 0,
    markers: [],
    selectedCountry: null,
    hudAlpha: 0,
    hudTargetAlpha: 0
};

const COUNTRY_CODES = {
    'United Kingdom': 'GB', 'EIRE': 'IE', 'Germany': 'DE', 'France': 'FR', 'Netherlands': 'NL',
    'Australia': 'AU', 'Spain': 'ES', 'Switzerland': 'CH', 'Belgium': 'BE', 'Sweden': 'SE',
    'Japan': 'JP', 'Portugal': 'PT', 'USA': 'US', 'Norway': 'NO', 'Italy': 'IT',
    'Channel Islands': 'JE', 'Finland': 'FI', 'Cyprus': 'CY', 'Austria': 'AT', 'Denmark': 'DK',
    'Poland': 'PL', 'Greece': 'GR', 'Singapore': 'SG', 'Lebanon': 'LB', 'Canada': 'CA',
    'Israel': 'IL', 'Iceland': 'IS', 'Brazil': 'BR', 'RSA': 'ZA', 'Bahrain': 'BH',
    'United Arab Emirates': 'AE', 'Malta': 'MT', 'Lithuania': 'LT', 'Czech Republic': 'CZ',
    'European Community': 'EU', 'Saudi Arabia': 'SA'
};

function getFlagEmoji(countryName) {
    const code = COUNTRY_CODES[countryName];
    if (!code) return '🌐';
    return code.toUpperCase().replace(/./g, char => String.fromCodePoint(char.charCodeAt(0) + 127397));
}

let globeRetry = 0;
let globeFetchTimer = null;

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, ch => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
}

function stopGlobeRotation() {
    globeState.running = false;
    if (globeState.raf) {
        cancelAnimationFrame(globeState.raf);
        globeState.raf = null;
    }
}

function formatShortUsd(val) {
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
    if (val >= 1_000) return `$${Math.round(val / 1_000)}K`;
    return `$${val.toFixed(0)}`;
}

function loadMarketInsightsAndGlobe() {
    renderGlobe3D();

    clearTimeout(globeFetchTimer);
    fetch('/api/market-insights', { cache: 'no-store' })
        .then(res => {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        })
        .then(resData => {
            if (!resData || !Array.isArray(resData.globe_points)) return;
            globeRetry = 0;

            const k = resData.kpi || {};
            const elCountries = document.getElementById('kpiTotalCountries');
            const elTopCountry = document.getElementById('kpiTopCountry');
            const elTotalRev = document.getElementById('kpiTotalRevenue');
            const elIntlRatio = document.getElementById('kpiIntlRatio');

            if (elCountries && k.total_countries !== undefined) elCountries.innerText = `${k.total_countries} Quốc Gia`;
            if (elTopCountry && k.top_country !== undefined) elTopCountry.innerText = k.top_country;
            if (elTotalRev && k.total_revenue_str !== undefined) elTotalRev.innerText = k.total_revenue_str;
            if (elIntlRatio && k.intl_ratio_str !== undefined) elIntlRatio.innerText = k.intl_ratio_str;

            const tbody = document.getElementById('topMarketsTableBody');
            if (tbody && Array.isArray(resData.top_table) && resData.top_table.length > 0) {
                tbody.innerHTML = resData.top_table.map((row, idx) => {
                    const colorClass = idx === 0 ? 'text-success' : (idx <= 2 ? 'text-info' : 'text-light');
                    return `
                        <tr>
                            <td>${getFlagEmoji(row.country)} ${escapeHtml(row.country)}</td>
                            <td class="${colorClass} fw-bold">${formatShortUsd(Number(row.revenue) || 0)}</td>
                            <td>${row.percentage}%</td>
                        </tr>
                    `;
                }).join('');

                const insightBox = document.getElementById('marketNetworkInsight');
                if (insightBox) {
                    const leader = resData.top_table[0];
                    const secondary = resData.top_table.slice(1, 4).map(r => r.country).join(', ');
                    insightBox.innerHTML = `<i class="fa-solid fa-circle-info text-info me-1"></i> <strong class="text-white">Phân tích tự động:</strong> Thị trường <strong class="text-info">${escapeHtml(leader.country)}</strong> chiếm <strong class="text-success">${leader.percentage}%</strong> tổng doanh thu (<strong class="text-warning">${formatShortUsd(Number(leader.revenue) || 0)}</strong>). Các thị trường kế tiếp gồm <span class="text-white fw-semibold">${escapeHtml(secondary)}</span> đóng vai trò mở rộng nguồn thu quốc tế.`;
                }
            }

            renderGlobeWithData(resData.globe_points);
        })
        .catch(err => {
            console.error('Lỗi khi tải dữ liệu thị trường:', err);
            const page = document.getElementById('globe-page');
            if (globeRetry < 3 && page && page.classList.contains('active-page')) {
                globeRetry++;
                globeFetchTimer = setTimeout(loadMarketInsightsAndGlobe, 3000 * globeRetry);
            }
        });
}

function renderGlobeWithData(countries) {
    const clean = countries
        .filter(c => c && isFinite(c.lat) && isFinite(c.lon))
        .map(c => {
            const pct = Number(c.percentage) || 0;
            return {
                name: String(c.name),
                lat: Number(c.lat),
                lon: Number(c.lon),
                rev: Number(c.rev) || 0,
                orders: Number(c.orders) || 0,
                percentage: pct,
                size: Math.max(6, Math.min(40, Number(c.size) || 10)),
                color: pct > 50 ? '#2CA02C' : (pct > 2 ? '#1f77b4' : '#ff7f0e')
            };
        })
        .sort((a, b) => b.size - a.size);

    globeState.countries = clean;
    if (!globeState.inited) renderGlobe3D();
}

function globeResize() {
    const s = globeState;
    const w = s.container.clientWidth;
    const h = s.container.clientHeight;
    if (!w || !h) return false;
    const dpr = window.devicePixelRatio || 1;
    if (w === s.w && h === s.h && dpr === s.dpr) return true;

    s.w = w; s.h = h; s.dpr = dpr;
    s.canvas.width = Math.round(w * dpr);
    s.canvas.height = Math.round(h * dpr);
    s.canvas.style.width = w + 'px';
    s.canvas.style.height = h + 'px';
    s.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    s.base = Math.min(w, h) / 2 * GLOBE_FILL;
    s.proj.translate([w / 2, h / 2]);
    return true;
}

function globeDraw() {
    const s = globeState, ctx = s.ctx, proj = s.proj, path = s.path;
    const cx = s.w / 2, cy = s.h / 2, r = s.base * s.zoom;

    proj.scale(r).rotate([-s.lon, -s.lat]);
    ctx.clearRect(0, 0, s.w, s.h);

    ctx.beginPath(); path({ type: 'Sphere' });
    const ocean = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    ocean.addColorStop(0, '#0d1420');
    ocean.addColorStop(1, '#05080e');
    ctx.fillStyle = ocean;
    ctx.fill();

    ctx.beginPath(); path(s.graticule);
    ctx.strokeStyle = 'rgba(59, 74, 94, 0.18)';
    ctx.lineWidth = 0.5;
    ctx.stroke();

    if (s.land) {
        ctx.beginPath(); path(s.land);
        ctx.fillStyle = '#161d27';
        ctx.fill();
        ctx.strokeStyle = 'rgba(46, 160, 67, 0.4)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
    }

    if (s.borders) {
        ctx.beginPath(); path(s.borders);
        ctx.strokeStyle = 'rgba(46, 160, 67, 0.75)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
    }

    ctx.beginPath(); path({ type: 'Sphere' });
    const shade = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.2, cx, cy, r);
    shade.addColorStop(0, 'rgba(255,255,255,0.04)');
    shade.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = shade;
    ctx.fill();

    ctx.save();
    ctx.shadowColor = 'rgba(44, 160, 44, 0.35)';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = '#3b4a5e';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); path({ type: 'Sphere' });
    ctx.stroke();
    ctx.restore();

    const center = [s.lon, s.lat];
    s.markers = [];
    const labels = [];

    for (const c of s.countries) {
        const dist = d3.geoDistance(center, [c.lon, c.lat]);
        if (dist >= Math.PI / 2 - 0.02) continue;
        const p = proj([c.lon, c.lat]);
        if (!p || isNaN(p[0]) || isNaN(p[1])) continue;
        const rad = c.size / 2;

        ctx.save();
        ctx.beginPath();
        ctx.arc(p[0], p[1], rad, 0, Math.PI * 2);
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = c.color;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();

        s.markers.push({ c, x: p[0], y: p[1], r: rad });
        labels.push({ c, x: p[0], y: p[1], rad, dist });
    }

    const smooth = (v) => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
    const fs = Math.min(13, Math.max(10, 10 + (s.zoom - 1) * 1.5));
    const th = fs + 1;
    const queue = [];

    if (s.countryLabels.length) {
        const fade = smooth(s.labelAlpha);
        if (fade > 0.02) {
            for (const f of s.countryLabels) {
                const dist = d3.geoDistance(center, [f.lon, f.lat]);
                if (dist >= Math.PI / 2 - 0.05) continue;
                const facing = Math.min(1, (Math.PI / 2 - dist) / 0.35);
                const tw = f.tw * fs / GLOBE_LABEL_FONT_PX;
                const onScreen = Math.sqrt(f.area) * r;
                const lod = smooth((onScreen / tw - GLOBE_LABEL_FIT) / 0.12);
                const a = fade * facing * lod;
                if (a < 0.02) continue;
                const p = proj([f.lon, f.lat]);
                if (!p || isNaN(p[0]) || isNaN(p[1])) continue;
                queue.push({ name: f.name, x: p[0], y: p[1], tw, a, dot: null });
            }
        }
    } else {
        const zA = smooth((s.zoom - 1.15) / 0.15);
        if (zA > 0.02) {
            ctx.save();
            ctx.font = `bold ${fs}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
            for (const L of labels) {
                const facing = Math.min(1, Math.max(0, (Math.PI / 2 - L.dist) / 0.35));
                const a = zA * facing;
                if (a < 0.02) continue;
                queue.push({ name: L.c.name, x: L.x, y: L.y, tw: ctx.measureText(L.c.name).width, a, dot: L });
            }
            ctx.restore();
        }
    }

    if (queue.length) {
        ctx.save();
        ctx.font = `bold ${fs}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineJoin = 'round';

        const placed = s.markers.map(m => [m.x - m.r - 1, m.y - m.r - 1, m.x + m.r + 1, m.y + m.r + 1]);
        const overlaps = (box) => placed.some(q => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1]);

        for (const Q of queue) {
            const dot = Q.dot || s.markers.find(m => Math.hypot(m.x - Q.x, m.y - Q.y) < m.r + 12) || null;
            const lx = dot ? dot.x : Q.x;
            const spots = dot ? [dot.y + dot.r + 4, dot.y - dot.r - 4 - th] : [Q.y - th / 2];

            let ty = null;
            for (const y of spots) {
                const box = [lx - Q.tw / 2 - 2, y - 1, lx + Q.tw / 2 + 2, y + th + 1];
                if (!overlaps(box)) { ty = y; placed.push(box); break; }
            }
            if (ty === null) continue;

            ctx.globalAlpha = Q.a;
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
            ctx.strokeText(Q.name, lx, ty);
            ctx.fillStyle = '#e6edf3';
            ctx.fillText(Q.name, lx, ty);
        }
        ctx.restore();
    }

    if (s.hudAlpha > 0.01 && s.selectedCountry) {
        const c = s.selectedCountry;
        const p = proj([c.lon, c.lat]);
        const distToCenter = d3.geoDistance(center, [c.lon, c.lat]);
        const isVisible = (distToCenter < Math.PI / 2 - 0.02) && p && !isNaN(p[0]);

        if (isVisible) {
            ctx.save();
            ctx.globalAlpha = s.hudAlpha;
            const sx = p[0], sy = p[1];
            const targetX = sx > cx ? sx - 220 : sx + 80;
            const targetY = sy > cy ? sy - 150 : sy - 80;
            
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx, sy - 20);
            ctx.lineTo(targetX, targetY);
            ctx.strokeStyle = 'rgba(46, 160, 67, 0.8)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 4]);
            ctx.stroke();
            ctx.setLineDash([]);

            const boxWidth = 205;
            const boxHeight = 110;
            
            ctx.beginPath();
            ctx.rect(targetX, targetY - boxHeight / 2, boxWidth, boxHeight);
            ctx.fillStyle = 'rgba(5, 8, 14, 0.88)';
            ctx.fill();
            
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(46, 160, 67, 0.9)';
            ctx.shadowColor = 'rgba(46, 160, 67, 1)';
            ctx.shadowBlur = 10;
            ctx.stroke();
            
            ctx.shadowBlur = 0;
            ctx.lineWidth = 2;
            const cornerSize = 10;
            const yTop = targetY - boxHeight / 2;
            const yBot = targetY + boxHeight / 2;
            
            ctx.beginPath();
            ctx.moveTo(targetX, yTop + cornerSize); ctx.lineTo(targetX, yTop); ctx.lineTo(targetX + cornerSize, yTop);
            ctx.moveTo(targetX + boxWidth - cornerSize, yTop); ctx.lineTo(targetX + boxWidth, yTop); ctx.lineTo(targetX + boxWidth, yTop + cornerSize);
            ctx.moveTo(targetX + boxWidth, yBot - cornerSize); ctx.lineTo(targetX + boxWidth, yBot); ctx.lineTo(targetX + boxWidth - cornerSize, yBot);
            ctx.moveTo(targetX + cornerSize, yBot); ctx.lineTo(targetX, yBot); ctx.lineTo(targetX, yBot - cornerSize);
            ctx.stroke();

            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            const flag = getFlagEmoji(c.name);

            ctx.font = 'bold 14px "Segoe UI", Roboto, sans-serif';
            ctx.fillStyle = '#ff9a2e';
            ctx.fillText(`${flag}  ${c.name.toUpperCase()}`, targetX + 14, yTop + 14);
            
            ctx.beginPath();
            ctx.moveTo(targetX + 14, yTop + 34);
            ctx.lineTo(targetX + 80, yTop + 34);
            ctx.strokeStyle = '#3b4a5e';
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.font = '12px "Segoe UI", Roboto, sans-serif';
            ctx.fillStyle = '#8b949e';
            ctx.fillText("DOANH THU:", targetX + 14, yTop + 44);
            ctx.fillText("TỶ TRỌNG:", targetX + 14, yTop + 64);
            ctx.fillText("SỐ ĐƠN:", targetX + 14, yTop + 84);
            
            ctx.font = 'bold 12px "Segoe UI", Roboto, sans-serif';
            ctx.fillStyle = '#f0f6fc';
            ctx.fillText(`$${c.rev.toLocaleString()}`, targetX + 92, yTop + 44);
            ctx.fillText(`${c.percentage.toFixed(1)}%`, targetX + 92, yTop + 64);
            ctx.fillStyle = '#58a6ff';
            ctx.fillText((c.orders || 0).toLocaleString(), targetX + 92, yTop + 84);

            ctx.restore();
        }
    }    
}

function globeFrame(ts) {
    const s = globeState;
    if (!s.running) return;
    s.raf = requestAnimationFrame(globeFrame);

    if (!s.container.offsetParent || !globeResize()) { s.last = null; return; }

    if (s.last === null) s.last = ts;
    const dt = Math.min(ts - s.last, 100);
    s.last = ts;

    if (!s.dragging && ts >= s.resumeAt) {
        s.lon = (s.lon + GLOBE_SPEED * dt / 1000) % 360;
    }

    s.zoom += (s.zoomTarget - s.zoom) * (1 - Math.exp(-dt / 90));
    s.hudAlpha += (s.hudTargetAlpha - s.hudAlpha) * (1 - Math.exp(-dt / 150));
    if (Math.abs(s.zoomTarget - s.zoom) < 0.0005) s.zoom = s.zoomTarget;

    if (s.countryLabels.length) s.labelAlpha = Math.min(1, s.labelAlpha + dt / GLOBE_LABEL_FADE_MS);

    globeDraw();
}

function startGlobeRotation() {
    if (globeState.running) return;
    globeState.running = true;
    globeState.last = null;
    globeState.raf = requestAnimationFrame(globeFrame);
}

function geoLabelPoint(f) {
    let g = f;
    if (f.geometry && f.geometry.type === 'MultiPolygon') {
        let bestArea = -1;
        for (const coords of f.geometry.coordinates) {
            const poly = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: coords } };
            const area = d3.geoArea(poly);
            if (area > bestArea) { bestArea = area; g = poly; }
        }
    }
    return d3.geoCentroid(g);
}

function globeLoadWorld() {
    const s = globeState;
    const urls = [
        'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json',
        'https://cdn.plot.ly/world_110m.json'
    ];
    const tryLoad = (n) => {
        if (n >= urls.length) return;
        fetch(urls[n])
            .then(r => r.json())
            .then(world => {
                s.land = topojson.feature(world, world.objects.land);
                s.borders = topojson.mesh(world, world.objects.countries, (a, b) => a !== b);

                try {
                    const ctx = s.ctx;
                    ctx.save();
                    ctx.font = `bold ${GLOBE_LABEL_FONT_PX}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
                    s.countryLabels = topojson.feature(world, world.objects.countries).features
                        .filter(f => f.geometry && f.properties && f.properties.name)
                        .map(f => {
                            const c = geoLabelPoint(f);
                            return {
                                name: f.properties.name,
                                lon: c[0], lat: c[1],
                                area: d3.geoArea(f),
                                tw: ctx.measureText(f.properties.name).width
                            };
                        })
                        .filter(f => isFinite(f.lon) && isFinite(f.lat) && f.area > 0)
                        .sort((a, b) => b.area - a.area);
                    ctx.restore();
                } catch (e) {
                    s.countryLabels = [];
                }
            })
            .catch(() => tryLoad(n + 1));
    };
    tryLoad(0);
}

function globeBindEvents() {
    const s = globeState, el = s.container;

    el.addEventListener('pointerdown', (e) => {
        s.dragging = true;
        s.dragX = e.clientX; s.dragY = e.clientY;
        el.setPointerCapture(e.pointerId);
        if (s.tip) s.tip.style.display = 'none'; 
        s.hudTargetAlpha = 0; 
        el.style.cursor = 'grabbing';
    });

    el.addEventListener('pointermove', (e) => {
        const rect = el.getBoundingClientRect();
        const mx = e.clientX - rect.left, my = e.clientY - rect.top;

        if (s.dragging) {
            const k = (180 / Math.PI) / (s.base * s.zoom);
            s.lon -= (e.clientX - s.dragX) * k;
            s.lat = Math.max(-90, Math.min(90, s.lat + (e.clientY - s.dragY) * k));
            s.dragX = e.clientX; s.dragY = e.clientY;
            return;
        }

        let hit = null;
        for (let j = s.markers.length - 1; j >= 0; j--) {
            const m = s.markers[j];
            if (Math.hypot(mx - m.x, my - m.y) <= m.r + 3) { hit = m; break; }
        }
        if (hit) {
            const c = hit.c;
            s.tip.innerHTML = `<b>${escapeHtml(c.name)}</b><br>Doanh Thu: $${c.rev.toLocaleString()} USD<br>Tỷ trọng: ${c.percentage}%`;
            s.tip.style.display = 'block';
            const tw = s.tip.offsetWidth, th = s.tip.offsetHeight;
            let tx = mx + 14, ty = my + 14;
            if (tx + tw > s.w) tx = mx - tw - 14;
            if (ty + th > s.h) ty = my - th - 14;
            s.tip.style.left = Math.max(0, tx) + 'px';
            s.tip.style.top = Math.max(0, ty) + 'px';
            el.style.cursor = 'pointer';
        } else {
            s.tip.style.display = 'none';
            el.style.cursor = 'grab';
        }
    });

    const endDrag = (e) => {
        if (e && e.type === 'pointerup') {
            const dragDist = Math.hypot(e.clientX - s.dragX, e.clientY - s.dragY);
            if (dragDist < 5) { 
                const rect = el.getBoundingClientRect();
                const mx = e.clientX - rect.left, my = e.clientY - rect.top;
                
                let clickedMarker = null;
                for (let j = s.markers.length - 1; j >= 0; j--) {
                    const m = s.markers[j];
                    if (Math.hypot(mx - m.x, my - m.y) <= m.r + 8) { 
                        clickedMarker = m; break; 
                    }
                }

                if (clickedMarker) {
                    s.selectedCountry = clickedMarker.c;
                    s.hudTargetAlpha = 1;
                    s.lon = clickedMarker.c.lon;
                    s.lat = clickedMarker.c.lat;
                    s.zoomTarget = 2.2;
                } else {
                    s.hudTargetAlpha = 0;
                    s.selectedCountry = null;
                    s.zoomTarget = 1.0; 
                }
            }
        }

        if (!s.dragging) return;
        s.dragging = false;
        s.resumeAt = performance.now() + 1200;
        el.style.cursor = 'grab';
    };
    
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
    el.addEventListener('pointerleave', () => { if (!s.dragging && s.tip) s.tip.style.display = 'none'; });

    el.addEventListener('wheel', (e) => {
        e.preventDefault(); 
        s.zoomTarget = Math.max(GLOBE_MIN_ZOOM, Math.min(GLOBE_MAX_ZOOM, s.zoomTarget * Math.exp(-e.deltaY * 0.0015)));
        if (s.hudTargetAlpha > 0) {
            s.hudTargetAlpha = 0; 
            s.selectedCountry = null; 
        }
    }, { passive: false });

    el.addEventListener('dblclick', () => { 
        s.zoomTarget = 1.0; 
        s.hudTargetAlpha = 0;
        s.selectedCountry = null;
    });
}

function renderGlobe3D() {
    const s = globeState;
    const container = document.getElementById('globe3DChart');
    if (!container) return;

    if (!s.inited) {
        container.innerHTML = '';
        container.style.position = 'relative';
        container.style.overflow = 'hidden';
        container.style.touchAction = 'none';
        container.style.cursor = 'grab';

        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'position:absolute;top:0;left:0;display:block;';
        container.appendChild(canvas);

        const tip = document.createElement('div');
        tip.style.cssText = 'position:absolute;display:none;pointer-events:none;z-index:5;' +
            'background:rgba(22,26,34,0.96);border:1px solid #2d333b;color:#f0f6fc;' +
            'padding:6px 10px;border-radius:6px;font-size:13px;line-height:1.5;white-space:nowrap;' +
            'box-shadow:0 4px 12px rgba(0,0,0,0.5);';
        container.appendChild(tip);

        s.container = container;
        s.canvas = canvas;
        s.ctx = canvas.getContext('2d');
        s.tip = tip;
        s.proj = d3.geoOrthographic().clipAngle(90).precision(0.5);
        s.path = d3.geoPath(s.proj, s.ctx);
        s.graticule = d3.geoGraticule10();

        globeBindEvents();
        globeLoadWorld();
        s.inited = true;
    }

    globeResize();
    startGlobeRotation();
}

const PING_INTERVAL_MS = 5000;
const PING_TIMEOUT_MS = 5000;
const PING_GOOD_MAX = 100;
const PING_MEDIUM_MAX = 300;
const pingSamples = [];

const PING_COLORS = {
    checking: { color: '#e6edf3', glow: 'none' },
    good:     { color: '#3ddc3d', glow: '0 0 10px rgba(61, 220, 61, 0.6)' },
    medium:   { color: '#ff9a2e', glow: '0 0 10px rgba(255, 154, 46, 0.6)' },
    bad:      { color: '#ff4d5e', glow: '0 0 10px rgba(255, 77, 94, 0.6)' }
};

function setPingStatus(level, label) {
    const icon = document.getElementById('serverPingIcon');
    const text = document.getElementById('serverPingText');
    if (!icon || !text) return;
    ['ping-checking', 'ping-good', 'ping-medium', 'ping-bad'].forEach(c => {
        icon.classList.remove(c);
        text.classList.remove(c);
    });
    icon.classList.add('ping-' + level);
    text.classList.add('ping-' + level);

    const c = PING_COLORS[level] || PING_COLORS.checking;
    text.style.color = c.color;
    text.style.textShadow = c.glow;
    icon.style.color = c.color;
    icon.style.filter = c.glow === 'none' ? 'none' : `drop-shadow(${c.glow.replace(/^0 0 10px /, '0 0 5px ')})`;
    text.textContent = label;
}

async function measurePing() {
    if (!navigator.onLine) {
        pingSamples.length = 0;
        setPingStatus('bad', 'Mất kết nối');
        return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
    try {
        const start = performance.now();
        const res = await fetch('/static/js/main.js?ping=' + Date.now(), {
            method: 'HEAD',
            cache: 'no-store',
            signal: controller.signal
        });
        const ms = Math.round(performance.now() - start);
        if (!res.ok) throw new Error('HTTP ' + res.status);

        pingSamples.push(ms);
        if (pingSamples.length > 3) pingSamples.shift();
        const avg = Math.round(pingSamples.reduce((a, b) => a + b, 0) / pingSamples.length);

        if (avg <= PING_GOOD_MAX) setPingStatus('good', `Hoạt động (${avg}ms)`);
        else if (avg <= PING_MEDIUM_MAX) setPingStatus('medium', `Chập chờn (${avg}ms)`);
        else setPingStatus('bad', `Rất chậm (${avg}ms)`);
    } catch (err) {
        pingSamples.length = 0;
        setPingStatus('bad', 'Mất kết nối');
    } finally {
        clearTimeout(timer);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    measurePing();
    setInterval(() => {
        if (!document.hidden) measurePing();
    }, PING_INTERVAL_MS);
    window.addEventListener('online', measurePing);
    window.addEventListener('offline', measurePing);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) measurePing(); });
});

async function fetchExpertQuotes() {
    const quotesContainer = document.getElementById('expertQuotesContainer');
    if (!quotesContainer) return;

    const fallbackQuotes = [
        {
            title: "Phân tích RFM là chìa khóa để khai mở giá trị vòng đời khách hàng trong kỷ nguyên số.",
            desc: "Việc kết hợp mô hình học máy XGBoost với dữ liệu giao dịch không chỉ giúp dự báo chính xác mà còn tối ưu hóa chi phí tiếp thị mục tiêu lên đến 40%.",
            author: "Dr. Andrew Ng",
            time: "2 giờ trước",
            img: "https://i.pravatar.cc/150?img=11",
            link: "https://www.linkedin.com/"
        },
        {
            title: "Dòng tiền thương mại điện tử xuyên biên giới đang dịch chuyển mạnh mẽ.",
            desc: "Sự phân mảnh của chuỗi cung ứng toàn cầu đòi hỏi các hệ thống ERP phải có khả năng ra quyết định dựa trên luồng dữ liệu thời gian thực.",
            author: "Sarah Connor",
            time: "5 giờ trước",
            img: "https://i.pravatar.cc/150?img=33",
            link: "https://twitter.com/"
        }
    ];

    const renderQuotes = (quotesArray) => {
        let htmlContent = '';
        const displayItems = quotesArray.slice(0, 2); 

        displayItems.forEach((item, index) => {
            let timeAgo = item.time;
            if (!timeAgo) {
                const pubDate = new Date(item.pubDate);
                const now = new Date();
                const diffMs = now - pubDate;
                const diffHrs = Math.floor(diffMs / (1000 * 60 * 60));
                timeAgo = diffHrs > 0 ? `${diffHrs} giờ trước` : "Vừa xong";
                if (isNaN(diffHrs)) timeAgo = `${index + 2} giờ trước`;
            }

            const randomAvatar = item.img || `https://i.pravatar.cc/150?u=${encodeURIComponent(item.author || item.title)}`;

            htmlContent += `
                <div class="commentary-card ${index === 0 ? 'mb-3' : ''}">
                    <div class="commentary-title">
                        <i class="fa-solid fa-quote-left quote-icon"></i> ${escapeHtml(item.title)}
                    </div>
                    ${item.desc && index === 0 ? `<div class="commentary-text">${escapeHtml(item.desc.substring(0, 125))}...</div>` : ''}
                    <a href="${item.link}" target="_blank" class="expert-profile ${index === 1 ? 'mt-2' : ''}">
                        <img src="${randomAvatar}" alt="Avatar" class="expert-avatar">
                        <div class="expert-info">
                            <span class="expert-name">${escapeHtml(item.author || "Chuyên gia Phân tích")}</span>
                            <span class="expert-time">${escapeHtml(timeAgo)}</span>
                        </div>
                    </a>
                </div>
            `;
        });
        quotesContainer.innerHTML = htmlContent;
    };

    const rssUrl = 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664';
    const apiEndpoint = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`;

    try {
        const response = await fetch(apiEndpoint);
        const data = await response.json();
        
        if (data.status === 'ok' && data.items.length >= 2) {
            const mappedQuotes = data.items.map(item => {
                let authorName = item.author || "Financial Analyst";
                if (authorName.length > 30) authorName = "CNBC Analyst";
                let descText = item.description ? item.description.replace(/(<([^>]+)>)/gi, "").trim() : "";

                return {
                    title: item.title,
                    desc: descText,
                    author: authorName,
                    pubDate: item.pubDate,
                    link: item.link
                };
            });
            renderQuotes(mappedQuotes);
        } else {
            renderQuotes(fallbackQuotes);
        }
    } catch (error) {
        renderQuotes(fallbackQuotes);
    }
}

async function loadModelDiagnostics() {
    try {
        const res = await fetch('/api/model-diagnostics');
        if (!res.ok) return;
        const data = await res.json();
        if (data.status === 'ok') {
            const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
            setEl('diagAlgorithm', data.algorithm || 'XGBClassifier');
            setEl('diagEstimators', data.n_estimators);
            setEl('diagMaxDepth', data.max_depth);
            setEl('diagLearningRate', data.learning_rate);
            setEl('diagObjective', data.objective);
            if (Array.isArray(data.features)) {
                setEl('diagFeatures', data.features.join(', '));
            }
            setEl('diagCustomersCount', `${Number(data.total_customers_indexed || 0).toLocaleString()} khách hàng`);

            if (data.feature_importances) {
                renderFeatureImportanceChart(data.feature_importances);
            }

            renderSegmentDistributionChart(data.segment_stats || [], data.rfm_error);

            if (Array.isArray(data.segment_stats) && data.segment_stats.length > 0) {
                data.segment_stats.forEach(s => {
                    setEl(`statCluster${s.code}`, `${s.count.toLocaleString()} KH • $${Math.round(s.revenue).toLocaleString()}`);
                });

                const profileTbody = document.getElementById('clusterProfileTableBody');
                if (profileTbody) {
                    profileTbody.innerHTML = data.segment_stats.map(s => {
                        const badgeCls = s.code === 2 ? 'bg-success' : (s.code === 1 ? 'bg-danger' : 'bg-primary');
                        return `
                            <tr>
                                <td><span class="badge ${badgeCls}">${s.code}</span></td>
                                <td class="fw-bold">${escapeHtml(s.name)}</td>
                                <td>${s.count.toLocaleString()}</td>
                                <td class="text-success fw-bold">$${s.revenue.toLocaleString()}</td>
                                <td>${s.avg_recency}</td>
                                <td>${s.avg_frequency}</td>
                                <td class="text-info fw-bold">$${s.avg_monetary.toLocaleString()}</td>
                            </tr>
                        `;
                    }).join('');
                }
            }

            if (data.strategies) {
                if (data.strategies[0]) setEl('playbook0', data.strategies[0]);
                if (data.strategies[1]) setEl('playbook1', data.strategies[1]);
                if (data.strategies[2]) setEl('playbook2', data.strategies[2]);
            }
        }
    } catch (err) {
        console.warn('Chưa tải được thông số chẩn đoán mô hình:', err);
    }
}

async function clearSystemCache() {
    const msgEl = document.getElementById('cacheStatusMsg');
    try {
        const res = await fetch('/api/cache/clear', { method: 'POST' });
        const data = await res.json();
        if (msgEl) msgEl.textContent = data.message || 'Đã làm mới cache.';
        loadModelDiagnostics();
    } catch (err) {
        if (msgEl) msgEl.textContent = 'Lỗi khi làm mới cache.';
    }
}