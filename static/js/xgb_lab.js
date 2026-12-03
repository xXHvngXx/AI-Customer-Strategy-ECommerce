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
    loadLabMetrics();
    runSensitivitySweep();
    loadTreeInsights();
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
        xaxis: { title: 'Nhãn Dự Báo (XGBoost)', side: 'bottom' },
        yaxis: { title: 'Nhãn Chuẩn (K-Means)', autorange: 'reversed' },
        annotations: annotations,
        margin: { t: 20, b: 55, l: 135, r: 20 },
        height: 330
    };

    Plotly.newPlot(chartEl, heatmapData, layout, { responsive: true });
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

        Plotly.newPlot(chartEl, traces, layout, { responsive: true });
    } catch (err) {
        console.error('Lỗi mô phỏng đường cong xác suất:', err);
    }
}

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

    Plotly.newPlot(chartEl, traces, layout, { responsive: true });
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