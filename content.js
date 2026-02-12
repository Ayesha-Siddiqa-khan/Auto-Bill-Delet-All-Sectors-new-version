// content.js – Auto cancels bills with enhanced controls
(function() {
  'use strict';
  
  console.log("===========================================");
  console.log("🚀 AUTO BILL CANCELLER LOADED!");
  console.log("===========================================");
  
  if (window.__autoBillCancellerRunning) {
    console.log("⚠️ Already running, skipping...");
    alert("⚠️ Auto Bill Canceller is already running!");
    return;
  }
  window.__autoBillCancellerRunning = true;

  const log = (...args) => console.log("[AutoBillCanceller]", ...args);
  const warn = (...args) => console.warn("[AutoBillCanceller]", ...args);

  // Show startup notification
  const startupNotification = document.createElement('div');
  startupNotification.style.cssText = `
    position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
    z-index: 99999999; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    color: white; padding: 30px; border-radius: 15px;
    box-shadow: 0 10px 40px rgba(0,0,0,0.5); font-family: Arial, sans-serif;
    text-align: center; min-width: 300px;
  `;
  startupNotification.innerHTML = `
    <div style="font-size: 48px; margin-bottom: 15px;">🚀</div>
    <div style="font-size: 20px; font-weight: bold; margin-bottom: 10px;">Auto Bill Canceller</div>
    <div style="font-size: 14px; opacity: 0.9;">Initializing...</div>
  `;
  document.body.appendChild(startupNotification);
  setTimeout(() => startupNotification.remove(), 2000);

  // Global control flags and settings
  let shouldStop = false;
  let shouldSkip = false;
  let shouldSkipRow = false;
  let isPaused = false;
  let processedBills = 0;
  let currentSectorIndex = 0;
  let sectorsToSkip = new Set();
  let currentRowSignature = '';
  let currentRowLabel = '';
  let skipRowTargetSignature = '';
  let skippedRowsInCurrentSector = new Set();
  let failedAttemptsByRow = new Map();
  let currentSectorSkippedRows = 0;
  let currentSectorTotalUnpaid = 0;
  const sectorStates = new Map();
  
  // Default settings
  let settings = {
    itemsPerPage: 2000,
    delayAfterClick: 1000,
    delayAfterCancel: 1500,
    delayBetweenSectors: 3000
  };

  // ========== UTILITY FUNCTIONS ==========
  const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  
  async function waitWhilePaused() {
    while (isPaused) {
      await wait(500);
    }
  }

  async function waitFor(getter, timeout = 10000, step = 200) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      await waitWhilePaused();
      if (shouldStop || shouldSkip) return null;
      const value = getter();
      if (value) return value;
      await wait(step);
    }
    return null;
  }

  const isVisible = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) 
      && style.visibility !== "hidden" 
      && style.display !== "none";
  };

  function triggerAllEvents(element, value = null) {
    try {
      const tagName = element.tagName;
      const nativeSetter = Object.getOwnPropertyDescriptor(
        tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype,
        'value'
      )?.set;
      
      if (nativeSetter && value !== null) {
        nativeSetter.call(element, value);
      }

      const events = [
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
        new MouseEvent('mouseup', { bubbles: true, cancelable: true }),
        new MouseEvent('click', { bubbles: true, cancelable: true }),
        new Event('focus', { bubbles: true }),
        new Event('input', { bubbles: true, cancelable: true }),
        new Event('change', { bubbles: true, cancelable: true }),
        new Event('blur', { bubbles: true })
      ];

      events.forEach(evt => element.dispatchEvent(evt));

      if (window.jQuery) {
        window.jQuery(element).trigger('change').trigger('input');
      }
    } catch (e) {
      log('Event trigger error:', e.message);
    }
  }

  // ========== SETTINGS MODAL ==========
  function showSettingsModal(sectorDropdown) {
    return new Promise((resolve) => {
      const sectors = [];
      for (let i = 1; i < sectorDropdown.options.length; i++) {
        const option = sectorDropdown.options[i];
        sectors.push({
          value: option.value,
          text: option.text.trim(),
          index: i
        });
      }

      const modal = document.createElement('div');
      modal.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        z-index: 99999999; background: rgba(0,0,0,0.85);
        display: flex; align-items: center; justify-content: center;
        font-family: Arial, sans-serif; overflow-y: auto; padding: 20px;
      `;
      
      const content = document.createElement('div');
      content.style.cssText = `
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        padding: 30px; border-radius: 15px;
        box-shadow: 0 10px 40px rgba(0,0,0,0.5);
        max-width: 700px; width: 100%; color: white;
      `;
      
      content.innerHTML = `
        <div style="font-size: 28px; font-weight: bold; margin-bottom: 25px; text-align: center;">
          ⚙️ Auto Bill Canceller Settings
        </div>
        
        <!-- Settings Section -->
        <div style="background: rgba(255,255,255,0.1); padding: 20px; border-radius: 10px; margin-bottom: 20px;">
          <div style="font-size: 18px; font-weight: bold; margin-bottom: 15px;">⏱️ Timing Settings</div>
          
          <div style="margin-bottom: 15px;">
            <label style="display: block; font-size: 14px; margin-bottom: 8px;">Items Per Page:</label>
            <input type="number" id="itemsPerPage" value="2000" min="10" max="5000" style="width: 100%; padding: 10px; border: none; border-radius: 5px; font-size: 14px;">
            <div style="font-size: 11px; opacity: 0.7; margin-top: 5px;">Default: 2000 (processes more bills at once)</div>
          </div>
          
          <div style="margin-bottom: 15px;">
            <label style="display: block; font-size: 14px; margin-bottom: 8px;">Delay After Click (ms):</label>
            <input type="number" id="delayAfterClick" value="1000" min="500" max="5000" step="100" style="width: 100%; padding: 10px; border: none; border-radius: 5px; font-size: 14px;">
            <div style="font-size: 11px; opacity: 0.7; margin-top: 5px;">Time to wait after clicking buttons (default: 1000ms)</div>
          </div>
          
          <div style="margin-bottom: 15px;">
            <label style="display: block; font-size: 14px; margin-bottom: 8px;">Delay After Cancel (ms):</label>
            <input type="number" id="delayAfterCancel" value="1500" min="500" max="5000" step="100" style="width: 100%; padding: 10px; border: none; border-radius: 5px; font-size: 14px;">
            <div style="font-size: 11px; opacity: 0.7; margin-top: 5px;">Time to wait after cancelling a bill (default: 1500ms)</div>
          </div>
          
          <div style="margin-bottom: 0;">
            <label style="display: block; font-size: 14px; margin-bottom: 8px;">Delay Between Sectors (ms):</label>
            <input type="number" id="delayBetweenSectors" value="3000" min="1000" max="10000" step="500" style="width: 100%; padding: 10px; border: none; border-radius: 5px; font-size: 14px;">
            <div style="font-size: 11px; opacity: 0.7; margin-top: 5px;">Time to wait before moving to next sector (default: 3000ms)</div>
          </div>
        </div>
        
        <!-- Sector Skip Section -->
        <div style="background: rgba(255,255,255,0.1); padding: 20px; border-radius: 10px; margin-bottom: 20px;">
          <div style="font-size: 18px; font-weight: bold; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center;">
            <span>🎯 Select Sectors to Skip</span>
            <span id="selectedCount" style="background: rgba(255,255,255,0.2); padding: 4px 12px; border-radius: 12px; font-size: 12px;">0 selected</span>
          </div>
          <div id="sectorCheckboxes" style="max-height: 300px; overflow-y: auto; padding-right: 10px; margin-top: 15px;">
            ${sectors.map(sector => `
              <label style="display: flex; align-items: center; padding: 10px; margin: 5px 0; background: rgba(255,255,255,0.1); border-radius: 5px; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.2)'" onmouseout="this.style.background='rgba(255,255,255,0.1)'">
                <input type="checkbox" value="${sector.index}" style="margin-right: 12px; cursor: pointer; width: 18px; height: 18px;">
                <div style="flex: 1;">
                  <div style="font-size: 14px; font-weight: bold;">${sector.text}</div>
                  <div style="font-size: 11px; opacity: 0.7; margin-top: 2px;">Sector Index: ${sector.index}</div>
                </div>
              </label>
            `).join('')}
          </div>
          <div style="display: flex; gap: 10px; margin-top: 15px;">
            <button id="selectAllBtn" style="flex: 1; padding: 10px; border: none; background: #ff9800; color: white; border-radius: 8px; font-size: 13px; font-weight: bold; cursor: pointer;">
              ✅ Select All
            </button>
            <button id="clearAllBtn" style="flex: 1; padding: 10px; border: none; background: #9c27b0; color: white; border-radius: 8px; font-size: 13px; font-weight: bold; cursor: pointer;">
              ❌ Clear All
            </button>
          </div>
        </div>
        
        <button id="startBtn" style="width: 100%; padding: 18px; border: none; background: #4CAF50; color: white; border-radius: 10px; font-size: 18px; font-weight: bold; cursor: pointer; transition: all 0.3s;">
          🚀 Start Processing
        </button>
      `;
      
      modal.appendChild(content);
      document.body.appendChild(modal);
      
      // Update selected count
      function updateSelectedCount() {
        const checkboxes = document.querySelectorAll('#sectorCheckboxes input[type="checkbox"]:checked');
        const countEl = document.getElementById('selectedCount');
        const count = checkboxes.length;
        countEl.textContent = `${count} selected`;
        countEl.style.background = count > 0 ? 'rgba(255, 152, 0, 0.8)' : 'rgba(255,255,255,0.2)';
      }
      
      document.querySelectorAll('#sectorCheckboxes input[type="checkbox"]').forEach(cb => {
        cb.addEventListener('change', updateSelectedCount);
      });
      
      document.getElementById('selectAllBtn').onclick = () => {
        document.querySelectorAll('#sectorCheckboxes input[type="checkbox"]').forEach(cb => cb.checked = true);
        updateSelectedCount();
      };
      
      document.getElementById('clearAllBtn').onclick = () => {
        document.querySelectorAll('#sectorCheckboxes input[type="checkbox"]').forEach(cb => cb.checked = false);
        updateSelectedCount();
      };
      
      document.getElementById('startBtn').onclick = () => {
        const skipped = new Set(
          Array.from(document.querySelectorAll('#sectorCheckboxes input[type="checkbox"]:checked'))
            .map(cb => parseInt(cb.value))
        );
        
        const userSettings = {
          itemsPerPage: parseInt(document.getElementById('itemsPerPage').value) || 2000,
          delayAfterClick: parseInt(document.getElementById('delayAfterClick').value) || 1000,
          delayAfterCancel: parseInt(document.getElementById('delayAfterCancel').value) || 1500,
          delayBetweenSectors: parseInt(document.getElementById('delayBetweenSectors').value) || 3000
        };
        
        modal.remove();
        resolve({ skipped, settings: userSettings });
      };
    });
  }

  // ========== PROGRESS UI ==========
  let progressBox = null;
  let currentStepElement = null;
  const escapeHtml = (value) => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  
  function getSectorStateLabel(state) {
    switch (state) {
      case 'completed': return 'Complete';
      case 'running': return 'In Progress';
      case 'skipped': return 'Skipped';
      case 'stopped': return 'Stopped';
      case 'failed': return 'Failed';
      case 'incomplete': return 'Incomplete';
      case 'pending':
      default:
        return 'Pending';
    }
  }
  
  function setSectorState(sectorIndex, sectorName, state, note = '') {
    sectorStates.set(sectorIndex, { name: sectorName, state, note });
    renderSectorStatus();
  }
  
  function renderSectorStatus() {
    const completedEl = document.getElementById('completedSectors');
    const incompleteEl = document.getElementById('incompleteSectors');
    if (!completedEl || !incompleteEl) return;
    
    const sectors = Array.from(sectorStates.entries())
      .map(([index, value]) => ({ index, ...value }))
      .sort((a, b) => a.index - b.index);
    
    const completed = sectors.filter(item => item.state === 'completed');
    const incomplete = sectors.filter(item => item.state !== 'completed');
    
    if (completed.length === 0) {
      completedEl.innerHTML = '<div style="opacity:0.85;">No completed sectors yet</div>';
    } else {
      completedEl.innerHTML = completed.map(item => `
        <div style="display:flex; align-items:center; gap:8px; padding:4px 0; font-size:12px;">
          <span style="color:#c8f7c5;">✓</span>
          <span>${item.index} - ${escapeHtml(item.name)}</span>
        </div>
      `).join('');
    }
    
    if (incomplete.length === 0) {
      incompleteEl.innerHTML = '<div style="opacity:0.85;">No incomplete sectors</div>';
    } else {
      incompleteEl.innerHTML = incomplete.map(item => `
        <div style="display:flex; justify-content:space-between; gap:8px; padding:4px 0; font-size:12px;">
          <span>${item.index} - ${escapeHtml(item.name)}</span>
          <span style="opacity:0.9; white-space:nowrap;">${escapeHtml(item.note || getSectorStateLabel(item.state))}</span>
        </div>
      `).join('');
    }
  }
  
  function createProgressBox() {
    progressBox = document.createElement('div');
    progressBox.innerHTML = `
      <div style="cursor: move; padding: 10px; margin: -20px -20px 15px -20px; background: rgba(0,0,0,0.2); border-radius: 12px 12px 0 0;">
        <div style="font-size: 16px; font-weight: bold; display: flex; align-items: center; gap: 8px;">
          <span style="font-size: 20px;">[AB]</span>
          <span>Auto Bill Canceller</span>
        </div>
      </div>
      <div style="background: rgba(255,255,255,0.1); padding: 12px; border-radius: 8px; margin-bottom: 12px;">
        <div style="font-size: 14px; font-weight: bold; margin-bottom: 8px;">Progress</div>
        <div id="statsDisplay" style="font-size: 13px;">Starting...</div>
      </div>
      <div style="background: rgba(255,255,255,0.12); padding: 12px; border-radius: 8px; margin-bottom: 12px;">
        <div style="font-size: 14px; font-weight: bold; margin-bottom: 8px;">Sectors</div>
        <div style="max-height: 170px; overflow-y: auto; padding-right: 4px;">
          <div style="font-size: 13px; font-weight: bold; margin-bottom: 4px;">Completed Sectors</div>
          <div id="completedSectors" style="margin-bottom: 8px; opacity: 0.95;">No completed sectors yet</div>
          <div style="font-size: 13px; font-weight: bold; margin-bottom: 4px;">Incomplete Sectors</div>
          <div id="incompleteSectors" style="opacity: 0.95;">No pending sectors</div>
        </div>
      </div>
      <div id="currentStep" style="padding: 10px; background: rgba(255,255,255,0.1); border-radius: 5px; font-size: 13px; min-height: 20px;">Initializing...</div>
      <div style="display: flex; gap: 8px; margin-top: 12px;">
        <button id="skipRowBtn" style="flex: 1; padding: 10px; border: none; background: #ff9800; color: white; border-radius: 6px; font-size: 13px; font-weight: bold; cursor: pointer;">
          Skip Row
        </button>
        <button id="skipBtn" style="flex: 1; padding: 10px; border: none; background: #ff5722; color: white; border-radius: 6px; font-size: 13px; font-weight: bold; cursor: pointer;">
          Skip Sector
        </button>
        <button id="pauseBtn" style="flex: 1; padding: 10px; border: none; background: #2196F3; color: white; border-radius: 6px; font-size: 13px; font-weight: bold; cursor: pointer;">
          Pause
        </button>
      </div>
      <button id="stopBtn" style="width: 100%; margin-top: 8px; padding: 12px; border: none; background: #f44336; color: white; border-radius: 6px; font-size: 14px; font-weight: bold; cursor: pointer;">
        Stop
      </button>
    `;
    progressBox.style.cssText = `
      position: fixed; top: 20px; right: 20px; z-index: 9999999;
      background: linear-gradient(135deg, #f44336 0%, #e91e63 100%);
      color: white; padding: 20px; border-radius: 12px;
      box-shadow: 0 8px 32px rgba(0,0,0,0.3);
      font-family: Arial, sans-serif; min-width: 320px; max-width: 380px;
    `;
    document.body.appendChild(progressBox);

    currentStepElement = document.getElementById('currentStep');
    renderSectorStatus();

    document.getElementById('skipRowBtn').onclick = () => {
      if (currentRowSignature) {
        shouldSkipRow = true;
        skipRowTargetSignature = currentRowSignature;
        updateCurrentStep(`Row skip requested: ${currentRowLabel || ''}`.trim());
      } else {
        shouldSkipRow = true;
        skipRowTargetSignature = '';
        updateCurrentStep('Next unpaid row will be skipped');
      }
    };

    document.getElementById('skipBtn').onclick = () => {
      shouldSkip = true;
      updateCurrentStep('Skipping current sector...');
    };

    document.getElementById('pauseBtn').onclick = () => {
      isPaused = !isPaused;
      const btn = document.getElementById('pauseBtn');
      if (isPaused) {
        btn.style.background = '#4CAF50';
        btn.innerHTML = 'Resume';
        updateCurrentStep('Paused');
      } else {
        btn.style.background = '#2196F3';
        btn.innerHTML = 'Pause';
        updateCurrentStep('Resumed');
      }
    };

    document.getElementById('stopBtn').onclick = () => {
      shouldStop = true;
      document.getElementById('stopBtn').disabled = true;
      document.getElementById('stopBtn').style.background = '#999';
      updateCurrentStep('Stopping...');
    };
  }

  function updateStats(processedInSector = 0, totalUnpaid = 0, remainingUnpaid = 0) {
    const statsEl = document.getElementById('statsDisplay');
    if (statsEl) {
      statsEl.innerHTML = `
        <div>Current Sector: ${currentSectorIndex}</div>
        <div>Bills Cancelled: ${processedBills}</div>
        <div>Sector Progress: ${processedInSector}/${totalUnpaid}</div>
        <div>Rows Skipped In Sector: ${currentSectorSkippedRows}</div>
        <div>Remaining Unpaid Rows: ${remainingUnpaid}</div>
      `;
    }
  }

  function updateCurrentStep(message) {
    if (currentStepElement) {
      currentStepElement.innerHTML = message;
    }
    log(message);
  }

  // ========== FORM OPERATIONS ==========
  
  async function selectDropdown(selector, optionIndex, fieldName) {
    await waitWhilePaused();
    if (shouldStop) return false;

    updateCurrentStep(`🔍 Selecting ${fieldName}...`);

    const dropdown = await waitFor(() => {
      const el = document.querySelector(selector);
      return (el && isVisible(el)) ? el : null;
    }, 8000);

    if (!dropdown || shouldStop) {
      warn(`${fieldName} not found`);
      return false;
    }

    dropdown.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await wait(300);

    if (optionIndex >= dropdown.options.length) {
      warn(`Invalid option index for ${fieldName}`);
      return false;
    }

    dropdown.focus();
    await wait(200);
    dropdown.selectedIndex = optionIndex;
    dropdown.value = dropdown.options[optionIndex].value;
    triggerAllEvents(dropdown, dropdown.value);
    
    log(`✅ ${fieldName}: ${dropdown.options[optionIndex].text}`);
    updateCurrentStep(`✅ ${fieldName} selected`);
    await wait(settings.delayAfterClick);
    return true;
  }

  async function selectDropdownByValue(selectors, value, fieldName) {
    await waitWhilePaused();
    if (shouldStop) return false;

    updateCurrentStep(`🔍 Selecting ${fieldName}...`);
    log(`\n========== SEARCHING FOR ${fieldName.toUpperCase()} ==========`);

    // Try multiple selectors
    const selectorArray = Array.isArray(selectors) ? selectors : [selectors];
    
    // Log all selects on page
    const allSelects = Array.from(document.querySelectorAll('select'));
    log(`Total <select> elements found on page: ${allSelects.length}`);
    allSelects.forEach((sel, idx) => {
      log(`Select ${idx}:`, {
        name: sel.name,
        id: sel.id,
        className: sel.className,
        visible: isVisible(sel),
        optionsCount: sel.options.length,
        firstOption: sel.options[0]?.text
      });
    });

    const dropdown = await waitFor(() => {
      // Try provided selectors first
      for (const selector of selectorArray) {
        try {
          const el = document.querySelector(selector);
          if (el && isVisible(el)) {
            log(`✅ Found using selector: ${selector}`);
            return el;
          }
        } catch (e) {
          // Invalid selector, continue
        }
      }
      
      // Try finding by name attribute containing the field name
      for (const select of allSelects) {
        if (isVisible(select)) {
          const name = (select.name || '').toLowerCase();
          const id = (select.id || '').toLowerCase();
          const searchField = fieldName.toLowerCase();
          
          if (name.includes(searchField) || id.includes(searchField)) {
            log(`✅ Found by name/id match: name="${select.name}", id="${select.id}"`);
            return select;
          }
        }
      }
      
      // Try finding by nearby label
      const labels = Array.from(document.querySelectorAll('label'));
      for (const label of labels) {
        const labelText = label.textContent.toLowerCase();
        if (labelText.includes(fieldName.toLowerCase())) {
          // Try different ways to find associated select
          const forAttr = label.getAttribute('for');
          if (forAttr) {
            const sel = document.getElementById(forAttr);
            if (sel && sel.tagName === 'SELECT' && isVisible(sel)) {
              log(`✅ Found by label[for]: "${label.textContent.trim()}"`);
              return sel;
            }
          }
          
          // Check parent and siblings
          const parent = label.parentElement;
          const select = parent?.querySelector('select');
          if (select && isVisible(select)) {
            log(`✅ Found by label parent: "${label.textContent.trim()}"`);
            return select;
          }
          
          const nextSelect = label.nextElementSibling;
          if (nextSelect?.tagName === 'SELECT' && isVisible(nextSelect)) {
            log(`✅ Found by label sibling: "${label.textContent.trim()}"`);
            return nextSelect;
          }
        }
      }
      
      return null;
    }, 10000);

    if (!dropdown || shouldStop) {
      warn(`❌ ${fieldName} not found after trying all methods`);
      return false;
    }

    dropdown.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await wait(500);

    log(`\n📋 ${fieldName} dropdown found with ${dropdown.options.length} options:`);
    
    let optionIndex = -1;
    for (let i = 0; i < dropdown.options.length; i++) {
      const opt = dropdown.options[i];
      const optValue = (opt.value || '').toLowerCase();
      const optText = (opt.text || '').toLowerCase().replace(/[\s\-_]/g, ''); // Remove spaces, hyphens, underscores
      const searchValue = String(value).toLowerCase().replace(/[\s\-_]/g, '');
      
      log(`  Option ${i}: text="${opt.text}", value="${opt.value}"`);
      
      // More flexible matching
      if (optValue.includes(searchValue) || 
          optText.includes(searchValue) ||
          optText === searchValue ||
          optValue.includes(value.toString()) ||
          opt.text.toLowerCase().includes(value.toString().toLowerCase())) {
        optionIndex = i;
        log(`  ✅ MATCH FOUND at index ${i}`);
      }
    }

    if (optionIndex === -1) {
      warn(`❌ Option "${value}" not found in ${fieldName}`);
      return false;
    }

    dropdown.focus();
    await wait(300);
    dropdown.selectedIndex = optionIndex;
    dropdown.value = dropdown.options[optionIndex].value;
    triggerAllEvents(dropdown, dropdown.value);
    
    log(`✅ ${fieldName} selected: "${dropdown.options[optionIndex].text}"`);
    updateCurrentStep(`✅ ${fieldName} selected`);
    await wait(settings.delayAfterClick);
    return true;
  }

  async function clickButton(buttonTexts) {
    await waitWhilePaused();
    if (shouldStop) return false;

    const textArray = Array.isArray(buttonTexts) ? buttonTexts : [buttonTexts];
    updateCurrentStep(`🔍 Finding button...`);
    
    log(`\n========== SEARCHING FOR BUTTON ==========`);
    log(`Search terms: ${textArray.join(', ')}`);

    // Log all clickable elements
    const allButtons = Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], a[role="button"]'));
    log(`Total clickable elements found: ${allButtons.length}`);
    
    allButtons.forEach((btn, idx) => {
      const text = (btn.textContent || btn.value || '').trim();
      const ariaLabel = btn.getAttribute('aria-label') || '';
      log(`Button ${idx}:`, {
        text: text,
        value: btn.value,
        ariaLabel: ariaLabel,
        type: btn.type,
        tagName: btn.tagName,
        visible: isVisible(btn),
        disabled: btn.disabled
      });
    });

    const button = await waitFor(() => {
      const buttons = Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], a[role="button"]'));
      
      for (const btn of buttons) {
        if (!isVisible(btn) || btn.disabled) continue;
        
        const text = (btn.textContent || btn.value || '').toLowerCase().trim();
        const ariaLabel = (btn.getAttribute('aria-label') || '').toLowerCase();
        const className = (btn.className || '').toLowerCase();
        
        for (const searchText of textArray) {
          const search = searchText.toLowerCase();
          if (text.includes(search) || ariaLabel.includes(search) || className.includes(search)) {
            log(`✅ Found matching button: "${btn.textContent || btn.value}"`);
            return btn;
          }
        }
      }
      
      // Also try form submission buttons
      const forms = document.querySelectorAll('form');
      for (const form of forms) {
        const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
        if (submitBtn && isVisible(submitBtn) && !submitBtn.disabled) {
          log(`✅ Found form submit button`);
          return submitBtn;
        }
      }
      
      return null;
    }, 10000);

    if (!button || shouldStop) {
      warn(`❌ Button not found. Searched for: ${textArray.join(', ')}`);
      return false;
    }

    button.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await wait(500);
    
    // Try multiple click methods
    button.focus();
    await wait(200);
    
    // Method 1: Direct click
    button.click();
    await wait(300);
    
    // Method 2: Trigger mouse events
    triggerAllEvents(button);
    
    log(`✅ Button clicked: "${button.textContent || button.value}"`);
    updateCurrentStep(`✅ Button clicked`);
    await wait(settings.delayAfterClick);
    return true;
  }

  async function setItemsPerPage() {
    await waitWhilePaused();
    if (shouldStop) return false;

    updateCurrentStep(`🔍 Setting items per page to ${settings.itemsPerPage}...`);
    log(`\n========== SETTING ITEMS PER PAGE ==========`);

    // Look for pagination dropdown - try multiple specific selectors first
    const dropdown = await waitFor(() => {
      // Try common pagination dropdown patterns
      const specificSelectors = [
        'select[name*="length"]',
        'select[name*="pageSize"]',
        'select[name*="perPage"]',
        '.dataTables_length select',
        '[class*="page-size"] select',
        '[class*="per-page"] select'
      ];
      
      for (const selector of specificSelectors) {
        try {
          const el = document.querySelector(selector);
          if (el && isVisible(el)) {
            log(`✅ Found using selector: ${selector}`);
            return el;
          }
        } catch (e) {
          // Invalid selector, continue
        }
      }
      
      // Fallback: Search through all visible selects
      const selects = Array.from(document.querySelectorAll('select'));
      log(`Checking ${selects.length} dropdowns for items per page...`);
      
      for (const sel of selects) {
        if (!isVisible(sel)) continue;
        
        // Check if this dropdown has typical pagination values
        const values = Array.from(sel.options).map(opt => opt.value);
        const texts = Array.from(sel.options).map(opt => opt.text);
        
        log(`Dropdown:`, {
          id: sel.id,
          name: sel.name,
          className: sel.className,
          values: values,
          texts: texts
        });
        
        // Look for dropdowns with pagination numbers
        const hasPaginationValues = values.some(v => 
          ['10', '20', '25', '50', '100', '200', '500', '1000', '2000', '5000'].includes(v)
        );
        
        // Also check by nearby text
        const parent = sel.closest('div, label, span');
        const parentText = parent?.textContent.toLowerCase() || '';
        const hasPaginationText = parentText.includes('entries') || 
                                  parentText.includes('items') || 
                                  parentText.includes('per page') ||
                                  parentText.includes('page') ||
                                  parentText.includes('show');
        
        if (hasPaginationValues || hasPaginationText) {
          log(`✅ Found items per page dropdown:`, {
            id: sel.id,
            name: sel.name,
            hasPaginationValues,
            hasPaginationText
          });
          return sel;
        }
      }
      
      return null;
    }, 8000);

    if (!dropdown) {
      warn('⚠️ Items per page dropdown not found - continuing anyway');
      return false;
    }

    dropdown.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await wait(800);

    // Log all available options
    log('📋 Available options in dropdown:');
    for (let i = 0; i < dropdown.options.length; i++) {
      log(`  ${i}: value="${dropdown.options[i].value}", text="${dropdown.options[i].text}"`);
    }

    // Try to find the target value or closest larger value
    const targetValue = settings.itemsPerPage.toString();
    let targetOption = -1;
    
    // First try exact match
    for (let i = 0; i < dropdown.options.length; i++) {
      if (dropdown.options[i].value === targetValue) {
        targetOption = i;
        log(`✅ Found exact match for ${targetValue} at index ${i}`);
        break;
      }
    }

    // If not found, try to find the largest available value
    if (targetOption === -1) {
      const values = Array.from(dropdown.options)
        .map((opt, idx) => ({ value: parseInt(opt.value) || 0, index: idx }))
        .filter(item => item.value > 0);
      
      if (values.length > 0) {
        const maxItem = values.reduce((max, item) => item.value > max.value ? item : max);
        targetOption = maxItem.index;
        log(`⚠️ Target ${targetValue} not found. Using largest value: ${maxItem.value} at index ${maxItem.index}`);
      }
    }

    // Last resort: use last option
    if (targetOption === -1 && dropdown.options.length > 1) {
      targetOption = dropdown.options.length - 1;
      log(`⚠️ Using last option as fallback: ${dropdown.options[targetOption].value}`);
    }

    if (targetOption !== -1) {
      // Multiple selection attempts
      dropdown.focus();
      await wait(400);
      
      // Attempt 1: Set by index
      dropdown.selectedIndex = targetOption;
      await wait(200);
      
      // Attempt 2: Set by value
      dropdown.value = dropdown.options[targetOption].value;
      await wait(200);
      
      // Trigger all events
      triggerAllEvents(dropdown, dropdown.value);
      await wait(500);
      
      // Force one more change trigger
      const changeEvent = new Event('change', { bubbles: true, cancelable: true });
      dropdown.dispatchEvent(changeEvent);
      
      log(`✅ Items per page set to: ${dropdown.options[targetOption].value}`);
      updateCurrentStep(`✅ Items per page: ${dropdown.options[targetOption].value}`);
      
      // Wait longer for table to fully reload
      await wait(settings.delayAfterClick * 4);
      return true;
    }

    warn('⚠️ Could not set items per page');
    return false;
  }

  // ========== ROW OPERATIONS ==========
  
  function getTableRows() {
    return Array.from(document.querySelectorAll('table tbody tr')).filter(row => {
      const cells = row.querySelectorAll('td');
      return cells.length > 0 && isVisible(row);
    });
  }

  function hasActionButton(row) {
    const cells = Array.from(row.querySelectorAll('td'));
    if (cells.length < 2) return false;
    
    // Check second-to-last column (Actions column)
    const actionCell = cells[cells.length - 2];
    const button = actionCell.querySelector('button, a, svg, [role="button"]');
    return button !== null && isVisible(button);
  }

  function findActionButton(row) {
    const cells = Array.from(row.querySelectorAll('td'));
    if (cells.length < 2) return null;
    
    const actionCell = cells[cells.length - 2];
    const button = actionCell.querySelector('button, a, svg, [role="button"]');
    return (button && isVisible(button)) ? button : null;
  }

  function normalizeStatusText(value) {
    return String(value || '').toLowerCase().replace(/[^a-z]/g, '');
  }

  function isUnpaidStatus(statusText) {
    const normalized = normalizeStatusText(statusText);
    return normalized.includes('unpaid');
  }

  function getStatusColumnIndex() {
    const headerRows = Array.from(document.querySelectorAll('table thead tr'));
    for (const headerRow of headerRows) {
      const headers = Array.from(headerRow.querySelectorAll('th, td'));
      const index = headers.findIndex(cell => (cell.textContent || '').toLowerCase().includes('status'));
      if (index !== -1) return index;
    }

    const fallbackHeader = document.querySelector('table tr');
    if (fallbackHeader) {
      const headers = Array.from(fallbackHeader.querySelectorAll('th, td'));
      const index = headers.findIndex(cell => (cell.textContent || '').toLowerCase().includes('status'));
      if (index !== -1) return index;
    }

    return -1;
  }

  function getRowStatusText(row, statusColumnIndex) {
    const cells = Array.from(row.querySelectorAll('td'));
    if (statusColumnIndex >= 0 && statusColumnIndex < cells.length) {
      return (cells[statusColumnIndex].textContent || '').trim();
    }
    return '';
  }

  function getRowSignature(row) {
    const cells = Array.from(row.querySelectorAll('td'));
    const usableCells = cells.slice(0, Math.max(1, cells.length - 2));
    const signature = usableCells
      .slice(0, 8)
      .map(cell => (cell.textContent || '').replace(/\s+/g, ' ').trim())
      .join('|');
    return signature || (row.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  }

  function getRowLabel(row) {
    const cells = Array.from(row.querySelectorAll('td'))
      .map(cell => (cell.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (cells.length >= 4) return `${cells[1]} / ${cells[3]}`;
    if (cells.length >= 2) return `${cells[0]} / ${cells[1]}`;
    return cells[0] || 'Unknown Row';
  }

  function registerSkippedRow(signature, reason = 'manual') {
    if (!signature || skippedRowsInCurrentSector.has(signature)) {
      return false;
    }
    skippedRowsInCurrentSector.add(signature);
    currentSectorSkippedRows += 1;
    log(`⏭️ Row skipped (${reason})`);
    return true;
  }

  function getUnpaidRows(rows, statusColumnIndex, options = {}) {
    const { requireAction = true, includeSkipped = false } = options;
    return rows.filter(row => {
      const statusText = getRowStatusText(row, statusColumnIndex);
      if (!isUnpaidStatus(statusText)) return false;
      if (requireAction && !hasActionButton(row)) return false;
      if (!includeSkipped) {
        const signature = getRowSignature(row);
        if (skippedRowsInCurrentSector.has(signature)) return false;
      }
      return true;
    });
  }

  async function cancelBill(row, index) {
    await waitWhilePaused();
    if (shouldStop || shouldSkip || shouldSkipRow) return false;

    try {
      updateCurrentStep(`🔍 Processing bill ${index + 1}...`);

      const actionBtn = findActionButton(row);
      if (!actionBtn) {
        warn(`No action button in row ${index + 1}`);
        return false;
      }

      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      await wait(500);

      // Click three-dot menu
      actionBtn.click();
      await wait(settings.delayAfterClick);

      // Find and click Cancel option
      updateCurrentStep('🔍 Looking for Cancel option...');
      const cancelBtn = await waitFor(() => {
        const items = Array.from(document.querySelectorAll('button, a, [role="menuitem"], li'));
        for (const item of items) {
          const text = (item.textContent || '').toLowerCase().trim();
          if (text === 'cancel' && isVisible(item)) {
            return item;
          }
        }
        return null;
      }, 5000);

      if (!cancelBtn || shouldStop || shouldSkip || shouldSkipRow) {
        warn('Cancel option not found');
        return false;
      }

      cancelBtn.click();
      await wait(settings.delayAfterClick);

      // Find and click confirmation button
      updateCurrentStep('🔍 Confirming cancellation...');
      const confirmBtn = await waitFor(() => {
        const buttons = Array.from(document.querySelectorAll('button'));
        for (const btn of buttons) {
          const text = (btn.textContent || '').toLowerCase().trim();
          if (text.includes('yes') && text.includes('cancel') && isVisible(btn)) {
            return btn;
          }
        }
        return null;
      }, 5000);

      if (!confirmBtn || shouldStop || shouldSkip || shouldSkipRow) {
        warn('Confirmation button not found');
        return false;
      }

      confirmBtn.click();
      await wait(settings.delayAfterCancel);

      processedBills++;
      log(`✅ Bill cancelled (Total: ${processedBills})`);
      updateCurrentStep(`✅ Bill cancelled`);
      return true;

    } catch (error) {
      warn(`Error cancelling bill ${index + 1}:`, error);
      return false;
    }
  }

  // ========== MAIN PROCESS ==========
  
  async function processSector(sectorIndex, sectorName) {
    await waitWhilePaused();
    if (shouldStop) {
      setSectorState(sectorIndex, sectorName, 'stopped', 'Stopped');
      return false;
    }

    if (sectorsToSkip.has(sectorIndex)) {
      log(`Skipping Sector ${sectorIndex}: ${sectorName} (pre-configured)`);
      updateCurrentStep(`Sector ${sectorIndex} skipped`);
      setSectorState(sectorIndex, sectorName, 'skipped', 'Pre-selected');
      return true;
    }

    shouldSkip = false;
    shouldSkipRow = false;
    currentSectorIndex = sectorIndex;
    currentRowSignature = '';
    currentRowLabel = '';
    skipRowTargetSignature = '';
    skippedRowsInCurrentSector = new Set();
    failedAttemptsByRow = new Map();
    currentSectorSkippedRows = 0;
    currentSectorTotalUnpaid = 0;
    setSectorState(sectorIndex, sectorName, 'running', 'In Progress');

    log(`\n${'='.repeat(60)}`);
    log(`PROCESSING SECTOR ${sectorIndex}: ${sectorName}`);
    log('='.repeat(60));

    const failSector = (state, note) => {
      setSectorState(sectorIndex, sectorName, state, note);
      if (note) updateCurrentStep(note);
    };

    const sectorSelected = await selectDropdown('select[name="sector"], #sector', sectorIndex, 'Sector');
    if (!sectorSelected || shouldStop || shouldSkip) {
      if (shouldStop) failSector('stopped', 'Stopped');
      else if (shouldSkip) failSector('skipped', 'Skipped by user');
      else failSector('failed', 'Sector select failed');
      return false;
    }

    const localitySelected = await selectDropdown('select[name="locality"], #locality', 1, 'Locality');
    if (!localitySelected || shouldStop || shouldSkip) {
      if (shouldStop) failSector('stopped', 'Stopped');
      else if (shouldSkip) failSector('skipped', 'Skipped by user');
      else failSector('failed', 'Locality select failed');
      return false;
    }

    const statusSelected = await selectDropdownByValue(
      ['#status', 'select[name="status"]', '#bill_status', 'select[name="bill_status"]', 'select'],
      'un-paid',
      'Status'
    );
    if (!statusSelected || shouldStop || shouldSkip) {
      if (shouldStop) failSector('stopped', 'Stopped');
      else if (shouldSkip) failSector('skipped', 'Skipped by user');
      else failSector('failed', 'Status select failed');
      return false;
    }

    const listClicked = await clickButton(['list bill', 'listbill', 'list', 'search', 'submit', 'filter']);
    if (!listClicked || shouldStop || shouldSkip) {
      if (shouldStop) failSector('stopped', 'Stopped');
      else if (shouldSkip) failSector('skipped', 'Skipped by user');
      else failSector('failed', 'List bill click failed');
      return false;
    }
    await wait(2000);

    const itemsSet = await setItemsPerPage();
    if (!itemsSet) {
      log('Could not set items per page, continuing anyway...');
    }

    let rows = getTableRows();
    const statusColumnIndex = getStatusColumnIndex();

    if (statusColumnIndex === -1) {
      warn('Status column not found; skipping sector for safety');
      failSector('incomplete', 'Status column not found');
      return true;
    }

    const unpaidRowsAll = getUnpaidRows(rows, statusColumnIndex, { requireAction: false, includeSkipped: true });
    const actionableUnpaidRows = getUnpaidRows(rows, statusColumnIndex, { requireAction: true, includeSkipped: false });
    currentSectorTotalUnpaid = unpaidRowsAll.length;

    log(`Found ${rows.length} rows in this sector`);
    log(`Unpaid rows: ${unpaidRowsAll.length}, actionable unpaid rows: ${actionableUnpaidRows.length}`);
    updateStats(0, currentSectorTotalUnpaid, unpaidRowsAll.length);

    if (rows.length === 0) {
      updateCurrentStep('No bills found');
      setSectorState(sectorIndex, sectorName, 'completed', 'No rows');
      return true;
    }

    if (currentSectorTotalUnpaid === 0) {
      updateCurrentStep('No unpaid rows in this sector');
      setSectorState(sectorIndex, sectorName, 'completed', 'No unpaid rows');
      return true;
    }

    if (actionableUnpaidRows.length === 0) {
      updateCurrentStep('Unpaid rows have no actions');
      setSectorState(sectorIndex, sectorName, 'incomplete', 'No action buttons for unpaid rows');
      return true;
    }

    let processedInSector = 0;
    while (true) {
      if (shouldStop) {
        log('Process stopped');
        break;
      }

      if (shouldSkip) {
        log('Skipping rest of sector');
        break;
      }

      rows = getTableRows();
      const remainingUnpaidRows = getUnpaidRows(rows, statusColumnIndex, { requireAction: false, includeSkipped: true });
      const remainingActionableRows = getUnpaidRows(rows, statusColumnIndex, { requireAction: true, includeSkipped: false });
      updateStats(processedInSector, currentSectorTotalUnpaid, remainingUnpaidRows.length);

      if (remainingUnpaidRows.length === 0) {
        log('All unpaid rows in this sector handled');
        break;
      }

      if (remainingActionableRows.length === 0) {
        log('No actionable unpaid rows remaining');
        break;
      }

      const rowToProcess = remainingActionableRows[0];
      currentRowSignature = getRowSignature(rowToProcess);
      currentRowLabel = getRowLabel(rowToProcess);

      if (shouldSkipRow) {
        if (!skipRowTargetSignature || skipRowTargetSignature === currentRowSignature) {
          registerSkippedRow(currentRowSignature, 'manual');
          shouldSkipRow = false;
          skipRowTargetSignature = '';
          updateCurrentStep(`Skipped row ${currentRowLabel}`);
          currentRowSignature = '';
          currentRowLabel = '';
          await wait(300);
          continue;
        }

        shouldSkipRow = false;
        skipRowTargetSignature = '';
      }

      const success = await cancelBill(rowToProcess, processedInSector);
      if (success) {
        processedInSector++;
        failedAttemptsByRow.delete(currentRowSignature);
        if (shouldSkipRow && skipRowTargetSignature === currentRowSignature) {
          shouldSkipRow = false;
          skipRowTargetSignature = '';
        }
      } else {
        const attempts = (failedAttemptsByRow.get(currentRowSignature) || 0) + 1;
        failedAttemptsByRow.set(currentRowSignature, attempts);

        if (shouldSkipRow && (!skipRowTargetSignature || skipRowTargetSignature === currentRowSignature)) {
          registerSkippedRow(currentRowSignature, 'manual');
          shouldSkipRow = false;
          skipRowTargetSignature = '';
          updateCurrentStep(`Skipped row ${currentRowLabel}`);
        } else if (attempts >= 2) {
          registerSkippedRow(currentRowSignature, `failed ${attempts} times`);
          updateCurrentStep(`Row skipped after repeated failure (${currentRowLabel})`);
        }
      }

      currentRowSignature = '';
      currentRowLabel = '';
      const liveUnpaidRows = getUnpaidRows(getTableRows(), statusColumnIndex, { requireAction: false, includeSkipped: true });
      updateStats(processedInSector, currentSectorTotalUnpaid, liveUnpaidRows.length);
      await wait(500);
    }

    const finalRows = getTableRows();
    const unresolvedUnpaidRows = getUnpaidRows(finalRows, statusColumnIndex, { requireAction: false, includeSkipped: true });
    updateStats(processedInSector, currentSectorTotalUnpaid, unresolvedUnpaidRows.length);

    if (shouldStop) {
      setSectorState(sectorIndex, sectorName, 'stopped', 'Stopped');
    } else if (shouldSkip) {
      setSectorState(sectorIndex, sectorName, 'skipped', 'Skipped by user');
    } else if (unresolvedUnpaidRows.length === 0 && currentSectorSkippedRows === 0) {
      setSectorState(sectorIndex, sectorName, 'completed', `Done (${processedInSector} cancelled)`);
    } else if (unresolvedUnpaidRows.length === 0) {
      setSectorState(sectorIndex, sectorName, 'incomplete', `${currentSectorSkippedRows} row(s) skipped`);
    } else {
      setSectorState(sectorIndex, sectorName, 'incomplete', `${unresolvedUnpaidRows.length} unpaid remaining`);
    }

    log(`Sector ${sectorIndex} complete (Cancelled: ${processedInSector}, Skipped Rows: ${currentSectorSkippedRows})`);
    return true;
  }

  async function startProcess() {
    log("\n" + "=".repeat(60));
    log("🚀 STARTING AUTO BILL CANCELLER");
    log("=".repeat(60));

    try {
      // Find sector dropdown
      const sectorDropdown = await waitFor(() => {
        const el = document.querySelector('select[name="sector"], #sector');
        return (el && isVisible(el)) ? el : null;
      }, 10000);

      if (!sectorDropdown) {
        throw new Error("Could not find Sector dropdown");
      }

      // Show settings modal and get configuration
      const config = await showSettingsModal(sectorDropdown);
      sectorsToSkip = config.skipped;
      settings = config.settings;

      log('⚙️ Settings:', settings);
      log('⏭️ Sectors to skip:', Array.from(sectorsToSkip).join(', ') || 'None');

      // Create progress UI
      createProgressBox();
      await wait(500);

      // Get all sectors
      const sectors = [];
      for (let i = 1; i < sectorDropdown.options.length; i++) {
        sectors.push({
          index: i,
          name: sectorDropdown.options[i].text.trim()
        });
      }

      sectorStates.clear();
      for (const sector of sectors) {
        if (sectorsToSkip.has(sector.index)) {
          setSectorState(sector.index, sector.name, 'skipped', 'Pre-selected');
        } else {
          setSectorState(sector.index, sector.name, 'pending', 'Pending');
        }
      }

      log(`Total sectors to process: ${sectors.length}`);

      // Process each sector sequentially
      for (let i = 0; i < sectors.length; i++) {
        const sector = sectors[i];

        if (shouldStop) {
          log('Process stopped by user');
          break;
        }

        await processSector(sector.index, sector.name);

        if (shouldSkip) {
          log(`Sector ${sector.index} skipped by user`);
          shouldSkip = false;
        }

        // Wait before next sector
        if (i < sectors.length - 1) {
          log(`Waiting ${settings.delayBetweenSectors}ms before next sector...`);
          updateCurrentStep('Waiting before next sector...');
          await wait(settings.delayBetweenSectors);
        }
      }

      log("\n" + "=".repeat(60));
      log("✅ ALL SECTORS PROCESSED!");
      log(`📊 Total bills cancelled: ${processedBills}`);
      log("=".repeat(60));

      updateCurrentStep(shouldStop ? '🛑 Process stopped' : `✅ Complete! ${processedBills} bills cancelled`);
      
      // Clean up after 10 seconds
      setTimeout(() => {
        if (progressBox) progressBox.remove();
        window.__autoBillCancellerRunning = false;
      }, 10000);

    } catch (error) {
      warn("❌ Fatal Error:", error);
      updateCurrentStep(`❌ Error: ${error.message}`);
      
      setTimeout(() => {
        if (progressBox) progressBox.remove();
        window.__autoBillCancellerRunning = false;
      }, 5000);
    }
  }

  // Start the process
  log("⏱️ Starting in 2 seconds...");
  setTimeout(startProcess, 2000);

})();
