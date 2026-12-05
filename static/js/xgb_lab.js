let activeSweepFeature = 'Recency';

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, ch => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
}

document.addEventListener('DOMContentLoaded', () => {
    const sidebar = document.getElementById('sidebar');
    const mainContent = document.getElementById('mainContent');
    const toggleInside = document.getElementById('toggleSidebarInside');
    const toggleOutside = document.getElementById('toggleSidebarOutside');

    const toggleMenu = () => {
        sidebar?.classList.toggle('collapsed');
        mainContent?.classList.toggle('expanded');
    };
    toggleInside?.addEventListener('click', toggleMenu);
    toggleOutside?.addEventListener('click', toggleMenu);

    bindSweepControls();
    bindRoiControls();

    loadLabMetrics();
    load3DClusterSpace();
    runRoiSimulation();
    runSensitivitySweep();
    loadTreeInsights();
    loadCrossValidationReport();
});

async function loadLabMetrics() {
    try {
        const res = await fetch('/api/xgb-lab-metrics');
        const data = await res.json();
        if (!res.ok || data.status !== 'ok') return;

        document.getElementById('labAccuracy').textContent = `${data.accuracy}%`;
        document.getElementById('labMacroF1').textContent = `${data.macro_f1}%`;
        document.getElementById('labTotalSample').textContent = `${Number(data.total_evaluated).toLocaleString()} KH`;

        renderConfusionMatrix(data.confusion_matrix, data.labels);
        renderClassReport(data.class_report);
        renderBorderlineCases(data.borderline_cases);
    } catch (err) {
        console.error('Lỗi tải dữ liệu kiểm định XGBoost:', err);
    }
}

function renderConfusionMatrix(matrix, labels) {
    const chartEl = document.getElementById('confusionMatrixChart');
    if (!chartEl || !Array.isArray(matrix)) return;

    const annotations = [];
    for (let i = 0; i < matrix.length; i++) {
        for (let j = 0; j < matrix[i].length; j++) {
            const val = matrix[i][j];
            annotations.push({
                x: labels[j],
                y: labels[i],
                text: `<b>${val.toLocaleString()}</b>`,
                showarrow: false,
                font: {
                    color: i === j ? '#ffffff' : '#c9d1d9',
                    size: 14
                }
            });
        }
    }

    const heatmapData = [{
        z: matrix,
        x: labels,
        y: labels,
        type: 'heatmap',
        colorscale: [
            [0, '#10151d'],
            [0.2, '#163828'],
            [1, '#2ca02c']
        ],
        showscale: false,
        hovertemplate: 'Thực tế: <b>%{y}</b><br>Dự báo: <b>%{x}</b><br>Số lượng: <b>%{z:,}</b><extra></extra>'
    }];

    const layout = {
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { color: '#e6edf3', size: 12 },
        xaxis: {
            title: { text: 'Nhãn Dự Báo (XGBoost)', standoff: 12 },
            side: 'bottom'
        },
        yaxis: {
            title: { text: 'Nhãn Chuẩn (K-Means)', standoff: 16 },
            autorange: 'reversed'
        },
        annotations: annotations,
        margin: { t: 20, b: 60, l: 165, r: 20 },
        height: 330
    };

    Plotly.newPlot(chartEl, heatmapData, layout, {
        responsive: true,
        displayModeBar: false
    });
}

function renderClassReport(report) {
    const tbody = document.getElementById('classReportBody');
    if (!tbody || !Array.isArray(report)) return;

    tbody.innerHTML = report.map(item => {
        const badgeCls = item.code === 2 ? 'bg-success' : (item.code === 1 ? 'bg-danger' : 'bg-primary');
        return `
            <tr>
                <td><span class="badge ${badgeCls} me-2">${item.code}</span><strong>${escapeHtml(item.name)}</strong></td>
                <td class="text-end fw-semibold">${item.precision}%</td>
                <td class="text-end fw-semibold">${item.recall}%</td>
                <td class="text-end text-success fw-bold">${item.f1}%</td>
                <td class="text-end">${Number(item.support).toLocaleString()}</td>
            </tr>
        `;
    }).join('');
}

/* ======================== KHÔNG GIAN PHÂN CỤM 3D RFM ======================== */
async function load3DClusterSpace() {
    const chartEl = document.getElementById('cluster3dChart');
    if (!chartEl) return;

    try {
        const res = await fetch('/api/xgb-cluster-3d?sample_limit=900');
        const data = await res.json();
        if (!res.ok) return;

        document.getElementById('badgeSilhouette').textContent = `Silhouette Score: ${data.silhouette_score}`;
        document.getElementById('badgeDisagreement').textContent = `Bất đồng nhãn: ${data.disagreement_count} / ${data.total_customers} KH`;

        render3DScatter(chartEl, data.points || [], data.centroids || []);
        renderCentroidsTable(data.centroids || []);
        renderDisagreementTable(data.borderline_cases || []);
    } catch (err) {
        console.error('Lỗi tải không gian cụm 3D:', err);
    }
}

function render3DScatter(chartEl, points, centroids) {
    const colors = { 0: '#1f77b4', 1: '#d62728', 2: '#2ca02c' };
    const names = { 0: 'Khách Hàng Thường (0)', 1: 'Khách Ngủ Đông (1)', 2: 'Khách VIP (2)' };

    const traces = [0, 1, 2].map(segId => {
        const sub = points.filter(p => p.segment_id === segId);
        return {
            x: sub.map(p => p.Recency),
            y: sub.map(p => p.Frequency),
            z: sub.map(p => p.Monetary),
            text: sub.map(p => `ID #${p.customer_id}<br>Tự tin: ${p.confidence_pct}%`),
            name: names[segId],
            mode: 'markers',
            type: 'scatter3d',
            marker: {
                size: segId === 2 ? 6 : 3.8,
                color: colors[segId],
                opacity: 0.82
            },
            hovertemplate: '<b>%{text}</b><br>Recency: %{x} ngày<br>Frequency: %{y} đơn<br>Monetary: $%{z:,.2f}<extra></extra>'
        };
    });

    if (centroids.length > 0) {
        traces.push({
            x: centroids.map(c => c.Recency),
            y: centroids.map(c => c.Frequency),
            z: centroids.map(c => c.Monetary),
            text: centroids.map(c => `Tâm cụm: ${c.segment_name}`),
            name: 'Tâm cụm (Centroids)',
            mode: 'markers',
            type: 'scatter3d',
            marker: {
                size: 10,
                color: '#ffdf5d',
                symbol: 'diamond',
                line: { color: '#000000', width: 1.5 }
            },
            hovertemplate: '<b>%{text}</b><br>R: %{x} | F: %{y} | M: $%{z:,.2f}<extra></extra>'
        });
    }

    const layout = {
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { color: '#e6edf3', size: 11 },
        scene: {
            xaxis: { title: 'Recency (Ngày)', backgroundcolor: '#0d1117', gridcolor: '#30363d', showbackground: true },
            yaxis: { title: 'Frequency (Đơn)', backgroundcolor: '#0d1117', gridcolor: '#30363d', showbackground: true },
            zaxis: { title: 'Monetary ($)', backgroundcolor: '#0d1117', gridcolor: '#30363d', showbackground: true },
            camera: {
                eye: { x: 1.55, y: 1.55, z: 1.15 }
            }
        },
        legend: { orientation: 'h', y: 1.05, x: 0.5, xanchor: 'center' },
        margin: { t: 10, b: 25, l: 10, r: 10 },
        height: 415
    };

    Plotly.newPlot(chartEl, traces, layout, { responsive: false , displayModeBar: false });
}

function renderCentroidsTable(centroids) {
    const tbody = document.getElementById('centroidsTableBody');
    if (!tbody) return;

    tbody.innerHTML = centroids.map(c => {
        const badgeCls = c.segment_id === 2 ? 'bg-success' : (c.segment_id === 1 ? 'bg-danger' : 'bg-primary');
        return `
            <tr>
                <td><span class="badge ${badgeCls}">${escapeHtml(c.segment_name)}</span></td>
                <td class="text-end">${Number(c.count).toLocaleString()}</td>
                <td class="text-end">${c.Recency}</td>
                <td class="text-end">${c.Frequency}</td>
                <td class="text-end text-warning fw-semibold">$${Number(c.Monetary).toLocaleString()}</td>
            </tr>
        `;
    }).join('');
}

function renderDisagreementTable(records) {
    const tbody = document.getElementById('disagreementTableBody');
    if (!tbody) return;

    if (records.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center text-success">100% đồng thuận giữa K-Means và XGBoost</td></tr>';
        return;
    }

    tbody.innerHTML = records.map(r => `
        <tr>
            <td class="fw-bold text-info">#${r.customer_id}</td>
            <td><small>${escapeHtml(r.kmeans_segment)}</small></td>
            <td><small class="text-warning fw-semibold">${escapeHtml(r.xgb_segment)}</small></td>
            <td class="text-end fw-semibold">${Number(r.confidence_pct).toFixed(2)}%</td>
        </tr>
    `).join('');
}

/* ======================== MÔ PHỎNG CHIẾN DỊCH & ROI ======================== */
function bindRoiControls() {
    document.getElementById('runRoiSimBtn')?.addEventListener('click', runRoiSimulation);
}

function fillRoiPreset(r, f, m, cost, disc, fBoost, mBoost, rNew) {
    document.getElementById('roiRecency').value = r;
    document.getElementById('roiFrequency').value = f;
    document.getElementById('roiMonetary').value = m;
    document.getElementById('roiCost').value = cost;
    document.getElementById('roiDiscount').value = disc;
    document.getElementById('roiFreqBoost').value = fBoost;
    document.getElementById('roiMonetaryBoost').value = mBoost;
    document.getElementById('roiRecencyReset').value = rNew;

    const badge = document.getElementById('roiRecommendationBadge');
    if (badge) {
        badge.textContent = 'Đã nạp thông số — Bấm nút vàng để chạy';
        badge.className = 'badge bg-dark border border-info text-info px-3 py-2';
    }
}


async function runRoiSimulation() {
    const formData = new URLSearchParams();
    formData.append('recency', document.getElementById('roiRecency')?.value || 45);
    formData.append('frequency', document.getElementById('roiFrequency')?.value || 18);
    formData.append('monetary', document.getElementById('roiMonetary')?.value || 4200);
    formData.append('campaign_cost', document.getElementById('roiCost')?.value || 35);
    formData.append('discount_rate', document.getElementById('roiDiscount')?.value || 0.12);
    formData.append('expected_freq_boost', document.getElementById('roiFreqBoost')?.value || 4);
    formData.append('expected_monetary_boost', document.getElementById('roiMonetaryBoost')?.value || 1500);
    formData.append('recency_reset_days', document.getElementById('roiRecencyReset')?.value || 3);

    try {
        const res = await fetch('/api/xgb-roi-simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: formData
        });
        const data = await res.json();
        if (!res.ok || data.status !== 'ok') return;

        document.getElementById('roiBeforeSeg').textContent = data.before.segment_name;
        document.getElementById('roiAfterSeg').textContent = data.after.segment_name;

        const lift = data.impact.vip_probability_lift_pct;
        document.getElementById('roiVipLift').textContent = `${lift >= 0 ? '+' : ''}${lift}%`;

        document.getElementById('roiGrossRev').textContent = `$${Number(data.impact.gross_incremental_revenue).toLocaleString()}`;

        const netEl = document.getElementById('roiNetProfit');
        const netVal = data.impact.net_profit;
        netEl.textContent = `${netVal >= 0 ? '+$' : '-$'}${Math.abs(netVal).toLocaleString()}`;
        netEl.className = netVal >= 0 ? 'fw-bold text-success' : 'fw-bold text-danger';

        document.getElementById('roiPercent').textContent = `${data.impact.roi_percent}%`;

        const badge = document.getElementById('roiRecommendationBadge');
        badge.textContent = data.impact.recommendation;
        badge.className = netVal > 0
            ? 'badge bg-success px-3 py-2'
            : 'badge bg-danger px-3 py-2';

        renderRoiProbabilityChart(data.before.probabilities, data.after.probabilities);
    } catch (err) {
        console.error('Lỗi mô phỏng ROI chiến dịch:', err);
    }
}

function renderRoiProbabilityChart(beforeProbs, afterProbs) {
    const chartEl = document.getElementById('roiCompareChart');
    if (!chartEl) return;

    const segNames = Object.keys(beforeProbs);
    const traces = [
        {
            x: segNames,
            y: segNames.map(k => beforeProbs[k]),
            name: 'Trước Chiến Dịch',
            type: 'bar',
            marker: { color: '#6e7681' }
        },
        {
            x: segNames,
            y: segNames.map(k => afterProbs[k]),
            name: 'Sau Chiến Dịch',
            type: 'bar',
            marker: { color: '#3fb950' }
        }
    ];

    const layout = {
        barmode: 'group',
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { color: '#e6edf3', size: 11 },
        yaxis: { title: 'Xác suất (%)', range: [0, 108], ticksuffix: '%', gridcolor: '#21262d' },
        legend: { orientation: 'h', y: 1.22, x: 0.5, xanchor: 'center' },
        margin: { t: 25, b: 35, l: 48, r: 10 },
        height: 190
    };

    Plotly.newPlot(chartEl, traces, layout, { responsive: false , displayModeBar: false });
}

/* ======================== VÙNG BIÊN & SENSITIVITY ======================== */
function renderBorderlineCases(cases) {
    const tbody = document.getElementById('borderlineTableBody');
    if (!tbody || !Array.isArray(cases)) return;

    tbody.innerHTML = cases.map(c => {
        const badgeCls = c.predicted_code === 2 ? 'bg-success' : (c.predicted_code === 1 ? 'bg-danger' : 'bg-primary');
        return `
            <tr>
                <td class="fw-bold text-info">#${c.customer_id}</td>
                <td class="text-end">${c.recency} ngày</td>
                <td class="text-end">${Number(c.frequency).toLocaleString()}</td>
                <td class="text-end">$${Number(c.monetary).toLocaleString()}</td>
                <td><span class="badge ${badgeCls}">${escapeHtml(c.predicted_name)}</span></td>
                <td class="text-end fw-bold text-warning">${c.confidence}%</td>
                <td>
                    <div class="progress" style="height: 16px; background-color: #0d1117;">
                        <div class="progress-bar bg-primary" style="width: ${c.p0}%" title="Thường: ${c.p0}%">${c.p0 >= 15 ? c.p0 + '%' : ''}</div>
                        <div class="progress-bar bg-danger" style="width: ${c.p1}%" title="Ngủ Đông: ${c.p1}%">${c.p1 >= 15 ? c.p1 + '%' : ''}</div>
                        <div class="progress-bar bg-success" style="width: ${c.p2}%" title="VIP: ${c.p2}%">${c.p2 >= 15 ? c.p2 + '%' : ''}</div>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function bindSweepControls() {
    const rSlider = document.getElementById('fixedRecency');
    const fSlider = document.getElementById('fixedFrequency');
    const mSlider = document.getElementById('fixedMonetary');

    rSlider?.addEventListener('input', () => {
        document.getElementById('valFixedRecency').textContent = rSlider.value;
    });
    fSlider?.addEventListener('input', () => {
        document.getElementById('valFixedFrequency').textContent = Number(fSlider.value).toLocaleString();
    });
    mSlider?.addEventListener('input', () => {
        document.getElementById('valFixedMonetary').textContent = `$${Number(mSlider.value).toLocaleString()}`;
    });

    document.querySelectorAll('.sweep-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.sweep-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activeSweepFeature = btn.dataset.feature || 'Recency';
            runSensitivitySweep();
        });
    });

    document.getElementById('runSweepBtn')?.addEventListener('click', runSensitivitySweep);
}

async function runSensitivitySweep() {
    const chartEl = document.getElementById('sensitivityChart');
    if (!chartEl) return;

    const formData = new URLSearchParams();
    formData.append('sweep_feature', activeSweepFeature);
    formData.append('recency', document.getElementById('fixedRecency')?.value || 30);
    formData.append('frequency', document.getElementById('fixedFrequency')?.value || 150);
    formData.append('monetary', document.getElementById('fixedMonetary')?.value || 3000);

    try {
        const res = await fetch('/api/xgb-sensitivity', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: formData
        });
        const data = await res.json();
        if (!res.ok || data.status !== 'ok') return;

        const traces = [
            {
                x: data.x_values,
                y: data.p0,
                name: 'Khách Hàng Thường (0)',
                mode: 'lines',
                line: { color: '#1f77b4', width: 2.5 }
            },
            {
                x: data.x_values,
                y: data.p1,
                name: 'Khách Ngủ Đông (1)',
                mode: 'lines',
                line: { color: '#d62728', width: 2.5 }
            },
            {
                x: data.x_values,
                y: data.p2,
                name: 'Khách VIP (2)',
                mode: 'lines',
                line: { color: '#2ca02c', width: 2.5 }
            }
        ];

        const layout = {
            paper_bgcolor: 'transparent',
            plot_bgcolor: 'transparent',
            font: { color: '#e6edf3', size: 12 },
            xaxis: { title: `Giá trị biến khảo sát: ${data.feature}`, gridcolor: '#21262d' },
            yaxis: { title: 'Xác suất Dự báo (%)', range: [-3, 105], ticksuffix: '%', gridcolor: '#21262d' },
            legend: { orientation: 'h', y: 1.14, x: 0.5, xanchor: 'center' },
            margin: { t: 35, b: 48, l: 55, r: 20 },
            height: 315
        };

        Plotly.newPlot(chartEl, traces, layout, { responsive: false , displayModeBar: false });
    } catch (err) {
        console.error('Lỗi mô phỏng đường cong xác suất:', err);
    }
}

/* ======================== BOOSTER ANATOMY & 5-FOLD CV ======================== */
async function loadTreeInsights() {
    try {
        const res = await fetch('/api/xgb-tree-insights');
        const data = await res.json();
        if (!res.ok || data.status !== 'ok') return;

        const arch = data.architecture || {};
        document.getElementById('badgeTotalTrees').textContent = `Tổng cây: ${arch.total_boosted_trees ?? '--'}`;
        document.getElementById('badgeSplitNodes').textContent = `Nút chia: ${Number(arch.total_split_nodes || 0).toLocaleString()}`;
        document.getElementById('badgeLeafNodes').textContent = `Nút lá: ${Number(arch.total_leaf_nodes || 0).toLocaleString()} (${arch.avg_leaves_per_tree || 0} lá/cây)`;

        renderImportanceComparison(data.importance_comparison);
        renderThresholdSummary(data.threshold_summary);
        renderTopSplitRules(data.top_split_rules);
    } catch (err) {
        console.error('Lỗi tải dữ liệu giải phẫu cây XGBoost:', err);
    }
}

function renderImportanceComparison(items) {
    const chartEl = document.getElementById('importanceCompareChart');
    if (!chartEl || !Array.isArray(items)) return;

    const features = items.map(i => i.feature);
    const traces = [
        {
            x: features,
            y: items.map(i => i.weight_pct),
            name: 'Weight (Tần suất chia)',
            type: 'bar',
            marker: { color: '#58a6ff' }
        },
        {
            x: features,
            y: items.map(i => i.gain_pct),
            name: 'Gain (Giảm Loss)',
            type: 'bar',
            marker: { color: '#3fb950' }
        },
        {
            x: features,
            y: items.map(i => i.cover_pct),
            name: 'Cover (Độ phủ mẫu)',
            type: 'bar',
            marker: { color: '#ff9a2e' }
        }
    ];

    const layout = {
        barmode: 'group',
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { color: '#e6edf3', size: 11.5 },
        yaxis: { title: 'Tỷ trọng (%)', range: [0, 108], ticksuffix: '%', gridcolor: '#21262d' },
        legend: { orientation: 'h', y: 1.18, x: 0.5, xanchor: 'center' },
        margin: { t: 35, b: 35, l: 50, r: 15 },
        height: 285
    };

    Plotly.newPlot(chartEl, traces, layout, { responsive: false, displayModeBar: false });
}

function renderThresholdSummary(rows) {
    const tbody = document.getElementById('thresholdSummaryBody');
    if (!tbody || !Array.isArray(rows)) return;

    tbody.innerHTML = rows.map(r => `
        <tr>
            <td class="fw-bold text-info">${escapeHtml(r.feature)}</td>
            <td class="text-end">${Number(r.split_count).toLocaleString()}</td>
            <td class="text-end">${Number(r.min_split).toLocaleString()}</td>
            <td class="text-end fw-bold text-warning">${Number(r.median_split).toLocaleString()}</td>
            <td class="text-end">${Number(r.max_split).toLocaleString()}</td>
            <td class="text-end text-success fw-semibold">${r.avg_gain}</td>
        </tr>
    `).join('');
}

function renderTopSplitRules(rules) {
    const tbody = document.getElementById('topSplitRulesBody');
    if (!tbody || !Array.isArray(rules)) return;

    tbody.innerHTML = rules.map(rule => {
        const badgeCls = rule.feature === 'Recency' ? 'bg-primary' : (rule.feature === 'Frequency' ? 'bg-warning text-dark' : 'bg-success');
        return `
            <tr>
                <td class="fw-bold text-secondary">Tree #${rule.tree_id}</td>
                <td><code>${escapeHtml(rule.node_id)}</code></td>
                <td><span class="badge ${badgeCls}">${escapeHtml(rule.feature)}</span></td>
                <td><code class="text-info fw-bold">${escapeHtml(rule.rule_text)}</code></td>
                <td class="text-end text-success fw-bold">${Number(rule.gain).toLocaleString()}</td>
                <td class="text-end">${Number(rule.cover).toLocaleString()}</td>
            </tr>
        `;
    }).join('');
}

async function loadCrossValidationReport() {
    try {
        const res = await fetch('/api/xgb-evaluation');
        const data = await res.json();
        if (!res.ok || data.status !== 'ok') return;

        const r = data.report;
        document.getElementById('cvMeanAcc').textContent = `Mean Acc: ${r.mean_accuracy_pct}% (±${r.std_accuracy_pct}%)`;
        document.getElementById('cvMeanF1').textContent = `Macro F1: ${r.mean_macro_f1}`;
        document.getElementById('cvMeanLoss').textContent = `Log-Loss: ${r.mean_log_loss}`;

        const foldsBody = document.getElementById('cvFoldsBody');
        if (foldsBody && Array.isArray(r.folds)) {
            foldsBody.innerHTML = r.folds.map(f => `
                <tr>
                    <td class="fw-bold text-info">Fold #${f.fold}</td>
                    <td class="text-end text-success fw-semibold">${f.accuracy_pct}%</td>
                    <td class="text-end">${f.macro_f1}</td>
                    <td class="text-end text-warning">${f.log_loss}</td>
                </tr>
            `).join('');
        }

        const chartEl = document.getElementById('permImportanceChart');
        if (chartEl && r.permutation_importance) {
            const feats = Object.keys(r.permutation_importance);
            const means = feats.map(f => r.permutation_importance[f].importance_mean);
            const stds = feats.map(f => r.permutation_importance[f].importance_std);

            Plotly.newPlot(chartEl, [{
                x: feats,
                y: means,
                error_y: { type: 'data', array: stds, visible: true, color: '#ffdf5d' },
                type: 'bar',
                marker: { color: ['#58a6ff', '#ff9a2e', '#3fb950'] }
            }], {
                paper_bgcolor: 'transparent',
                plot_bgcolor: 'transparent',
                font: { color: '#e6edf3', size: 11.5 },
                yaxis: { title: 'Độ giảm Macro F1', gridcolor: '#21262d' },
                margin: { t: 15, b: 35, l: 55, r: 15 },
                height: 215
            }, { responsive: false, displayModeBar: false });
        }
    } catch (err) {
        console.error('Lỗi tải báo cáo 5-Fold CV:', err);
    }
}