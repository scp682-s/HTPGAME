// frontend-integration.js

// 设置 API 基础 URL
window.API_BASE_URL = window.location.protocol === 'file:'
  ? 'http://127.0.0.1:3001'
  : '';

if (window.location.protocol === 'file:') {
  document.addEventListener('DOMContentLoaded', () => {
    const notice = document.createElement('div');
    notice.id = 'localStartupNotice';
    notice.setAttribute('role', 'alert');
    notice.style.cssText = 'position:fixed;inset:0 0 auto;background:#fff3cd;color:#664d03;padding:12px 16px;z-index:20000;text-align:center;line-height:1.6;';
    notice.textContent = '当前是直接打开的 HTML，完整游戏需要本地服务。请关闭此页，双击项目目录中的 start-local.cmd，或运行 npm run local。';
    document.body.appendChild(notice);
  });
}

// 报告历史记录管理
const ReportHistory = {
  storageKey: 'psychologyReports',
  unreadKey: 'unreadReports',

  // 获取所有报告
  getAll() {
    const data = localStorage.getItem(this.storageKey);
    return data ? JSON.parse(data) : [];
  },

  // 保存报告
  save(report) {
    const reports = this.getAll();
    const newReport = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      unread: true,
      ...report
    };
    reports.unshift(newReport);
    // 最多保存20条
    if (reports.length > 20) reports.pop();
    localStorage.setItem(this.storageKey, JSON.stringify(reports));
    this.updateUnreadBadge();
  },

  // 删除报告
  delete(id) {
    const reports = this.getAll().filter(r => r.id !== id);
    localStorage.setItem(this.storageKey, JSON.stringify(reports));
    this.updateUnreadBadge();
  },

  // 标记报告为已读
  markAsRead(id) {
    const reports = this.getAll();
    const report = reports.find(r => r.id === id);
    if (report) {
      report.unread = false;
      localStorage.setItem(this.storageKey, JSON.stringify(reports));
      this.updateUnreadBadge();
    }
  },

  // 标记所有报告为已读
  markAllAsRead() {
    const reports = this.getAll();
    reports.forEach(r => r.unread = false);
    localStorage.setItem(this.storageKey, JSON.stringify(reports));
    this.updateUnreadBadge();
  },

  // 获取未读数量
  getUnreadCount() {
    return this.getAll().filter(r => r.unread).length;
  },

  // 更新未读徽章
  updateUnreadBadge() {
    const btn = document.getElementById('viewReportBtn');
    if (!btn) return;

    let badge = btn.querySelector('.unread-badge');
    const unreadCount = this.getUnreadCount();

    if (unreadCount > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'unread-badge';
        btn.style.position = 'relative';
        btn.appendChild(badge);
      }
      badge.textContent = unreadCount;
      badge.style.display = 'block';
    } else if (badge) {
      badge.style.display = 'none';
    }
  }
};

// 模型输出只保留展示用标签，不允许加载外部资源或执行事件处理器。
function renderReport(content) {
  const template = document.createElement('template');
  template.innerHTML = String(content || '');
  const allowed = new Set(['TABLE', 'TBODY', 'THEAD', 'TR', 'TH', 'TD', 'H3', 'P', 'SPAN', 'BR', 'STRONG', 'UL', 'OL', 'LI']);
  for (const node of template.content.querySelectorAll('*')) {
    if (!allowed.has(node.tagName) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      node.replaceWith(document.createTextNode(node.textContent));
      continue;
    }
    const color = node.style.color;
    for (const attr of [...node.attributes]) node.removeAttribute(attr.name);
    if (node.tagName === 'SPAN' && /^rgb\([\d, ]+\)$/.test(color)) node.style.color = color;
    if (node.tagName === 'TABLE') node.style.cssText = 'width:100%;border-collapse:collapse';
    if (node.tagName === 'TD') node.style.cssText = 'padding:8px;border:1px solid #ddd';
  }
  document.getElementById('reportText').replaceChildren(template.content);
}

// 显示报告历史列表
async function showReportHistory() {
  const modal = document.getElementById('reportModal');
  const reportText = document.getElementById('reportText');

  let html = '<div style="max-height:400px; overflow-y:auto;">';
  html += '<h4 style="color:#667eea; margin-bottom:15px;">📋 历史报告记录</h4>';

  try {
    const clientId = localStorage.getItem('puzzle_client_id');
    const response = await fetch(window.API_BASE_URL + '/api/reports/list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId })
    });

    const result = await response.json();

    if (!response.ok || !result.success || result.reports.length === 0) {
      html += '<p style="text-align:center; color:#999; padding:40px 0;">暂无报告记录</p>';
    } else {
      result.reports.forEach(report => {
        const date = new Date(report.created_at * 1000);
        const dateStr = `${date.getMonth()+1}月${date.getDate()}日 ${date.getHours()}:${String(date.getMinutes()).padStart(2,'0')}`;

        // 只显示有效的数据
        const gridSize = report.grid_size || 0;
        const moves = report.moves || 0;
        const detailStr = (gridSize > 0 && moves >= 0) ? `${gridSize}×${gridSize} | ${moves}步` : '';

        html += `
          <div style="border:1px solid #e0e0e0; border-radius:10px; padding:12px; margin-bottom:10px; cursor:pointer; transition:all 0.2s;"
               onmouseover="this.style.background='#f5f5f5'"
               onmouseout="this.style.background='white'"
               onclick="viewReportFromDB(${report.id})">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div>
                <div style="font-weight:500; color:#333;">报告 #${report.id}</div>
                <div style="font-size:0.85rem; color:#666; margin-top:4px;">
                  ${dateStr}${detailStr ? ' | ' + detailStr : ''}
                </div>
              </div>
              <button onclick="event.stopPropagation(); deleteReportFromDB(${report.id})"
                      style="background:#ff4444; color:white; border:none; padding:6px 12px; border-radius:6px; cursor:pointer; font-size:0.85rem;">
                删除
              </button>
            </div>
          </div>
        `;
      });
    }
  } catch (error) {
    html += '<p style="text-align:center; color:#999; padding:40px 0;">加载失败</p>';
  }

  html += '</div>';
  html += '<button onclick="generateNewReport()" style="margin-top:15px; width:100%; padding:12px; background:#2ecc71; color:white; border:none; border-radius:10px; font-size:1rem; cursor:pointer;">➕ 生成新报告</button>';

  reportText.innerHTML = html;
  modal.style.display = 'flex';
}

// 查看历史报告
window.viewReport = function(id) {
  const reports = ReportHistory.getAll();
  const report = reports.find(r => r.id === id);
  if (!report) return;

  renderReport(report.content);
};

// 删除报告
window.deleteReport = function(id) {
  if (confirm('确定要删除这条报告吗？')) {
    ReportHistory.delete(id);
    showReportHistory();
  }
};

// 获取或创建 client_id
function getOrCreateClientId() {
  const key = 'puzzle_client_id';
  let clientId = localStorage.getItem(key);
  if (!clientId) {
    clientId = 'web-' + Date.now() + '-' + Math.random().toString(36).substring(2, 15);
    localStorage.setItem(key, clientId);
  }
  return clientId;
}

// 生成新报告
window.generateNewReport = async function() {
  const game = window.puzzleGame;
  if (!game || game.gameState !== 'completed') {
    alert('请先完成一局游戏');
    return;
  }

  const timeSeconds = Math.floor((Date.now() - game.startTime) / 1000);
  const clientId = getOrCreateClientId();

  // 从后端API获取完整的游戏状态（包含metrics）
  const gameState = game.apiClient.currentGame;

  const data = {
    client_id: clientId,
    game_id: 'game-' + Date.now() + '-' + Math.random().toString(36).substring(2, 9),
    time_seconds: timeSeconds,
    moves: game.moveCount,
    grid_size: game.gridSize,
    modifiers: {
      rotation: game.modifiers.rotation || false,
      hidden: game.modifiers.hidden || false,
      trickster: game.modifiers.trickster || false
    },
    image_name: document.getElementById('previewImage')?.src.match(/\/photo\/(\d+\.(?:png|jpg))$/i)?.[1] || '用户图片',
    piece_order: gameState?.metrics?.pieceOrder || [],
    time_intervals: gameState?.metrics?.timeIntervals || [],
    modification_count: gameState?.metrics?.modificationCount || 0,
    // 新增：行为统计数据
    behavior_log: gameState?.metrics?.behaviorLog || [],
    used_auto_solve: gameState?.metrics?.usedAutoSolve || false,
    undo_count: gameState?.metrics?.undoCount || 0,
    shuffle_count: gameState?.metrics?.shuffleCount || 0,
    rotate_count: gameState?.metrics?.rotateCount || 0
  };

  const modal = document.getElementById('reportModal');
  const reportText = document.getElementById('reportText');
  const btn = document.getElementById('viewReportBtn');

  if (!modal || !reportText) {
    alert('报告弹窗未找到');
    return;
  }

  // 按钮显示加载状态
  const originalBtnText = btn.innerHTML;
  btn.innerHTML = '⏳ 正在生成报告...';
  btn.disabled = true;

  // 先显示弹窗和加载提示
  reportText.innerHTML = '<div style="text-align:center; padding:40px;"><div style="font-size:2rem; margin-bottom:10px;">🔄</div><div>正在生成心理分析报告...</div></div>';
  modal.style.display = 'flex';

  try {
    const response = await fetch(window.API_BASE_URL + '/api/generate_report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const result = await response.json();

    if (response.status === 429) {
      throw new Error(result.error || '已达到当前 IP 的生成频率限制，请稍后重试。');
    }

    if (result.success) {
      // 保存到历史记录
      ReportHistory.save({
        content: result.report,
        grid_size: data.grid_size,
        moves: data.moves,
        time_seconds: data.time_seconds
      });

      renderReport(result.report);
    } else {
      throw new Error(result.error || '生成报告失败，请稍后重试。');
    }
  } catch (err) {
    const errorMessage = document.createElement('div');
    errorMessage.style.cssText = 'color:#e74c3c;text-align:center;padding:20px;';
    errorMessage.textContent = err.message === 'Failed to fetch' ? '网络错误，请检查网络后重试。' : err.message;
    reportText.replaceChildren(errorMessage);
  } finally {
    // 恢复按钮状态
    btn.innerHTML = originalBtnText;
    btn.disabled = false;
  }
};

// 主入口函数
async function generatePsychologyReport() {
  const game = window.puzzleGame;
  if (!game || game.gameState !== 'completed') {
    alert('请先完成一局游戏');
    return;
  }

  // 检查是否有历史记录
  const reports = ReportHistory.getAll();
  if (reports.length > 0) {
    // 有历史记录，显示列表
    showReportHistory();
  } else {
    // 没有历史记录，直接生成新报告
    generateNewReport();
  }
}

// 暴露给全局
window.generatePsychologyReport = generatePsychologyReport;

// 页面加载时初始化未读徽章
document.addEventListener('DOMContentLoaded', function() {
  setTimeout(() => {
    ReportHistory.updateUnreadBadge();
  }, 1000);
});

// 页面加载时更新未读徽章
document.addEventListener('DOMContentLoaded', function() {
  setTimeout(() => {
    ReportHistory.updateUnreadBadge();
  }, 1000);
});

// 从数据库查看报告
window.viewReportFromDB = async function(id) {
  try {
    const clientId = localStorage.getItem('puzzle_client_id');
    const response = await fetch(window.API_BASE_URL + '/api/reports/list', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId })
    });
    const result = await response.json();
    const report = result.reports.find(r => r.id === id);
    if (report) {
      renderReport(report.reportText);
    }
  } catch (error) {
    alert('加载报告失败');
  }
};

// 从数据库删除报告
window.deleteReportFromDB = async function(id) {
  if (confirm('确定要删除这条报告吗？')) {
    try {
      const response = await fetch(window.API_BASE_URL + '/api/reports/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportId: id, clientId: getOrCreateClientId() })
      });
      const result = await response.json();
      if (response.ok && result.success) {
        showReportHistory();
      } else {
        alert('删除失败');
      }
    } catch (error) {
      alert('删除失败: ' + error.message);
    }
  }
};
