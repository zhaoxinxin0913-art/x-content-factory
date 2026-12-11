// 批量媒体搬运前端逻辑
let currentMediaMode = 'single';

function switchMediaMode(mode) {
  currentMediaMode = mode;
  const singleEl = document.getElementById('single-mode');
  const batchEl = document.getElementById('batch-mode');
  const singleBtn = document.getElementById('modeSingle');
  const batchBtn = document.getElementById('modeBatch');
  
  if (mode === 'single') {
    singleEl.style.display = 'block';
    batchEl.style.display = 'none';
    singleBtn.style.background = '#000';
    singleBtn.style.color = '#fff';
    batchBtn.style.background = '#fff';
    batchBtn.style.color = '#000';
    batchBtn.style.border = '1.5px solid #000';
  } else {
    singleEl.style.display = 'none';
    batchEl.style.display = 'block';
    singleBtn.style.background = '#fff';
    singleBtn.style.color = '#000';
    singleBtn.style.border = '1.5px solid #000';
    batchBtn.style.background = '#000';
    batchBtn.style.color = '#fff';
  }
}

async function runBatchMedia() {
  const urlsText = document.getElementById('burls').value.trim();
  const t = document.getElementById('mtoken').value.trim();
  const MB = document.getElementById('mBtn');
  const ML = document.getElementById('mlog');
  const MR = document.getElementById('mresult');
  
  if (!urlsText || !t) return alert(T('fillLinkToken'));
  
  const urls = urlsText.split('\n').map(u => u.trim()).filter(u => u);
  if (urls.length === 0) return alert(T('atLeastOne'));
  if (urls.length > 40) return alert(T('max40'));
  
  MB.disabled = true;
  MB.textContent = T('batchProcessing', {n: urls.length});
  MR.classList.remove('show');
  ML.innerHTML = '';
  ML.classList.add('show');
  
  function MA(m,c){
    const d = document.createElement('div');
    d.className = 'ln' + (c ? ' ' + c : '');
    d.textContent = '[' + new Date().toLocaleTimeString() + '] ' + m;
    ML.appendChild(d);
    ML.scrollTop = ML.scrollHeight;
  }
  
  // 自动分批：每批8条，避免单次请求过长导致 failed to fetch
  const BATCH_SIZE = 5;
  const totalBatches = Math.ceil(urls.length / BATCH_SIZE);

  // ① 开抓前先探活 token，失效立即停止，避免整批白跑
  MA(T('checkingToken'), 'info');
  try {
    const ck = await fetch('/api/check-token', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ token: t })
    });
    const ckd = await ck.json();
    if (!ckd.valid) {
      MA(T('tokenInvalid'), 'err');
      MA('   (' + (ckd.error || (ckd.detail && ckd.detail.isLogin ? T('reasonLogin') : T('reasonNoContent'))) + ')', 'err');
      MB.disabled = false;
      MB.textContent = T('btnMedia');
      return;
    }
    MA(T('tokenValid'), 'ok');
  } catch(e) {
    MA(T('tokenCheckFail', {n: e.message}), 'info');
  }

  MA(T('splitInfo', {a: urls.length, b: totalBatches, n: BATCH_SIZE}), 'info');

  // 累积合并各波结果
  const d = { total: urls.length, succeeded: 0, failed: 0, results: [], errors: [] };

  try {
    for (let bi = 0; bi < totalBatches; bi++) {
      const chunk = urls.slice(bi * BATCH_SIZE, (bi + 1) * BATCH_SIZE);
      MA(T('waveStart', {a: bi + 1, b: totalBatches, n: chunk.length}), 'info');
      MB.textContent = T('waveProcessing', {a: bi + 1, b: totalBatches});

      let bd;
      try {
        const r = await fetch('/api/batch-media', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({urls: chunk, token: t})
        });
        bd = await r.json();
      } catch(e) {
        // 单波网络失败：标记该波全部为失败，继续下一波，不中断整体
        MA(T('waveNetErr', {n: bi + 1}) + ': ' + e.message, 'err');
        chunk.forEach(function(u){ d.failed++; d.errors.push({url: u, error: T('netError') + ': ' + e.message}); });
        continue;
      }

      if (bd.error) {
        MA(T('waveRetErr', {n: bi + 1}) + ': ' + bd.error, 'err');
        chunk.forEach(function(u){ d.failed++; d.errors.push({url: u, error: bd.error}); });
        continue;
      }

      // 合并本波结果
      d.succeeded += bd.succeeded || 0;
      d.failed += bd.failed || 0;
      if (bd.results) d.results = d.results.concat(bd.results);
      if (bd.errors) d.errors = d.errors.concat(bd.errors);
      MA(T('waveDone', {a: bi + 1, b: totalBatches, n: bd.succeeded||0}) + ', ' + (bd.failed||0) + ' ' + T('failLbl'), 'ok');
    }

    // ④ 失败链接单独重试通道：首轮失败的链接换新实例再跑一轮
    if (d.errors.length > 0) {
      const retryUrls = d.errors.map(function(e){ return e.url; }).filter(Boolean);
      if (retryUrls.length > 0) {
        MA(T('retryStart', {n: retryUrls.length}), 'info');
        MB.textContent = T('retryBtn', {n: retryUrls.length});
        // 清空旧的失败记录，重试结果重新累计
        d.errors = [];
        const prevFailed = d.failed;
        d.failed = 0;
        for (let ri = 0; ri < retryUrls.length; ri += BATCH_SIZE) {
          const rchunk = retryUrls.slice(ri, ri + BATCH_SIZE);
          try {
            const rr = await fetch('/api/batch-media', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({urls: rchunk, token: t})
            });
            const rbd = await rr.json();
            if (rbd.error) {
              rchunk.forEach(function(u){ d.failed++; d.errors.push({url: u, error: rbd.error}); });
              continue;
            }
            d.succeeded += rbd.succeeded || 0;
            d.failed += rbd.failed || 0;
            if (rbd.results) d.results = d.results.concat(rbd.results);
            if (rbd.errors) d.errors = d.errors.concat(rbd.errors);
          } catch(e) {
            rchunk.forEach(function(u){ d.failed++; d.errors.push({url: u, error: T('retryNetError') + ': ' + e.message}); });
          }
        }
        const rescued = prevFailed - d.failed;
        MA(T('retryDone', {n: rescued > 0 ? rescued : 0}), rescued > 0 ? 'ok' : 'info');
      }
    }

    MA(T('allDone', {a: d.succeeded, b: d.failed}), 'ok');
    
    // 渲染结果
    let html = '<h3>' + T('batchDoneTitle') + '</h3>';
    html += '<div style="display:flex;gap:12px;margin:14px 0">';
    html += '<div style="background:#e8f5e9;padding:10px 16px;border-radius:8px"><strong>' + d.succeeded + '</strong> ' + T('successLbl') + '</div>';
    if (d.failed > 0) {
      html += '<div style="background:#ffebee;padding:10px 16px;border-radius:8px"><strong>' + d.failed + '</strong> ' + T('failLbl') + '</div>';
    }
    html += '</div>';
    
    if (d.results && d.results.length > 0) {
      // 添加批量发送到飞书按钮
      html += '<div style="margin:16px 0"><button onclick="batchSendToFeishu()" id="batchFeishuBtn" style="padding:10px 20px;background:#00ba7c;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px;font-weight:500">' + T('sendFeishuBtn', {n: d.results.length}) + '</button></div>';
      
      html += '<h4 style="margin:20px 0 10px 0">' + T('extractResults') + '</h4>';
      // 保存结果到全局，供批量发送使用
      window.batchResults = d.results;
      
      d.results.forEach(function(item, idx) {
        html += '<div style="border:1px solid #e0e0e0;border-radius:10px;padding:16px;margin-bottom:12px">';
        html += '<div style="font-size:11px;color:#999;margin-bottom:6px">#' + (idx+1) + ' - ' + (item.category || 'General') + '</div>';
        html += '<div style="font-size:13px;color:#333;margin-bottom:8px;line-height:1.5">' + (item.text || '') + '</div>';
        html += '<div style="font-size:12px;color:#666;margin-bottom:8px">📎 ' + (item.images || 0) + ' ' + T('imgsLbl') + (item.video ? T('withVideo') : '') + '</div>';
        html += '<div style="display:flex;gap:6px;flex-wrap:wrap">';
        html += '<a href="' + (item.postUrl || '#') + '" target="_blank" style="font-size:11px;color:#1d9bf0;text-decoration:none">🔗</a>';
        if (item.imagePaths && item.imagePaths.length > 0) {
          item.imagePaths.forEach(function(p, i) {
            const url = '/output/_media/' + item.handle + '_' + item.tweetId + '/' + p;
            html += '<a href="' + url + '" target="_blank" style="font-size:11px;color:#1d9bf0;text-decoration:none" download>📷 ' + (i+1) + '</a>';
          });
        }
        if (item.videoPath) {
          const vurl = '/output/_media/' + item.handle + '_' + item.tweetId + '/' + item.videoPath;
          html += '<a href="' + vurl + '" target="_blank" style="font-size:11px;color:#1d9bf0;text-decoration:none" download>🎬</a>';
        }
        html += '</div></div>';
      });
    }
    
    if (d.errors && d.errors.length > 0) {
      html += '<h4 style="margin:20px 0 10px 0;color:#d32f2f">' + T('failListTitle') + '</h4>';
      d.errors.forEach(function(err) {
        html += '<div style="background:#ffebee;border-radius:8px;padding:12px;margin-bottom:8px;font-size:12px">';
        html += '<strong>' + err.url + '</strong><br><span style="color:#666">' + err.error + '</span>';
        html += '</div>';
      });
    }
    
    MR.innerHTML = html;
    MR.classList.add('show');
  } catch(e) {
    MA(e.message, 'err');
  }
  
  MB.disabled = false;
  MB.textContent = T('btnMedia');
}

// 批量发送到飞书
async function batchSendToFeishu() {
  if (!window.batchResults || window.batchResults.length === 0) {
    return alert('没有可发送的结果');
  }
  
  const btn = document.getElementById('batchFeishuBtn');
  if (!btn) return;

  // 读取用户自定义的飞书目标表格（留空则后端用默认）
  const feishuTarget = window.feishuTarget || {};
  if (feishuTarget.baseId && feishuTarget.tableId) {
    console.log('📤 发送到自定义表格:', feishuTarget);
  }
  
  btn.disabled = true;
  btn.textContent = T('sending', {n: '0/' + window.batchResults.length});
  
  let successCount = 0;
  let failCount = 0;
  const errors = [];
  
  // 并发发送（每次5个）
  const concurrency = 5;
  for (let i = 0; i < window.batchResults.length; i += concurrency) {
    const batch = window.batchResults.slice(i, i + concurrency);
    
    await Promise.allSettled(batch.map(async (item) => {
      try {
        // 防御性检查
        if (!item.outputDir || !item.imagePaths) {
          throw new Error('missing outputDir/imagePaths');
        }
        
        const res = await fetch('/api/send-to-feishu-batch', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            content: item.text,
            tags: item.origTags || item.cnTags || '',
            images: item.images || 0,
            mediaType: item.mediaType || (item.video ? '视频' : '图片'),
            imagePaths: item.imagePaths || [],
            videoPath: item.videoPath || '',
            outputDir: item.outputDir,
            baseId: feishuTarget.baseId || '',
            tableId: feishuTarget.tableId || ''
          })
        });
        
        const data = await res.json();
        if (data.success) {
          successCount++;
        } else {
          failCount++;
          errors.push({ url: item.postUrl, error: data.error || T('unknownError') });
        }
      } catch (e) {
        failCount++;
        errors.push({ url: item.postUrl, error: e.message });
      }
      
      // 更新进度
      btn.textContent = T('sending', {n: (successCount + failCount) + '/' + window.batchResults.length});
    }));
  }
  
  // 完成
  btn.textContent = '✅ ' + T('successLbl');
  btn.style.background = '#00ba7c';
  
  let message = T('sendDone') + '\\n\\n';
  message += '✅ ' + T('successLbl') + ': ' + successCount + '\\n';
  if (failCount > 0) {
    message += '❌ ' + T('failLbl') + ': ' + failCount + '\\n\\n';
    message += T('failDetailTitle') + '\\n';
    errors.slice(0, 3).forEach(err => {
      message += '• ' + err.url + ': ' + err.error + '\\n';
    });
    if (errors.length > 3) {
      message += T('moreFailed', {n: errors.length - 3});
    }
  }
  
  alert(message);
  
  setTimeout(() => {
    btn.disabled = false;
    btn.textContent = T('sendFeishuBtn', {n: window.batchResults.length});
  }, 2000);
}

// 加载飞书多维表格的子表列表
async function loadFeishuTables() {
  const urlInput = document.getElementById('feishuUrl');
  const sel = document.getElementById('feishuTableSelect');
  const status = document.getElementById('feishuTableStatus');
  const url = urlInput.value.trim();

  if (!url) {
    status.textContent = T('pasteFeishuFirst');
    status.style.color = '#d32f2f';
    return;
  }

  status.textContent = T('loadingTables');
  status.style.color = '#666';
  sel.style.display = 'none';

  try {
    const res = await fetch('/api/feishu-tables', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ url })
    });
    const d = await res.json();

    if (d.error) {
      status.textContent = '❌ ' + d.error;
      status.style.color = '#d32f2f';
      window.feishuTarget = {};
      return;
    }

    if (!d.tables || d.tables.length === 0) {
      status.textContent = T('noTables');
      status.style.color = '#d32f2f';
      return;
    }

    // 填充下拉
    sel.innerHTML = '';
    d.tables.forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.table_id;
      opt.textContent = t.name;
      // 链接里带的 table 优先选中
      if (d.defaultTableId && t.table_id === d.defaultTableId) opt.selected = true;
      sel.appendChild(opt);
    });
    sel.style.display = 'block';

    // 记录目标 + 选中事件
    const applyTarget = () => {
      window.feishuTarget = { baseId: d.baseId, tableId: sel.value };
      const name = sel.options[sel.selectedIndex].textContent;
      status.textContent = T('willSendTo', {n: name});
      status.style.color = '#00ba7c';
    };
    sel.onchange = applyTarget;
    applyTarget();

    status.textContent = T('tablesLoaded', {a: d.tables.length, n: sel.options[sel.selectedIndex].textContent});
    status.style.color = '#00ba7c';
  } catch (e) {
    status.textContent = T('loadFail') + ': ' + e.message;
    status.style.color = '#d32f2f';
    window.feishuTarget = {};
  }
}

// 导出到全局
window.switchMediaMode = switchMediaMode;
window.runBatchMedia = runBatchMedia;
window.batchSendToFeishu = batchSendToFeishu;
window.loadFeishuTables = loadFeishuTables;
window.currentMediaMode = function() { return currentMediaMode; };
