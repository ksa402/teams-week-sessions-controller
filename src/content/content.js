/**
 * Teams Week Controller: content script.
 */

(function () {
  if (window.__teamsWeekControllerInjected) return;
  window.__teamsWeekControllerInjected = true;

  // --- State ---
  const state = {
    isRunning: false,
    isPaused: false,
    shouldStop: false,
    currentIndex: 0,
    sessions: [],
    settings: {
      disableMic: true,
      disableCamera: true,
      disableChat: true,
      disableReactions: true,
    },
    logs: [],
    widgetCollapsed: false,
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function waitWithPause(ms) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (state.shouldStop) return;
      while (state.isPaused && !state.shouldStop) {
        await sleep(150);
      }
      await sleep(30);
    }
  }

  // --- Check if Element is Visible on Screen ---
  function isElementVisible(elem) {
    if (!elem) return false;
    const style = window.getComputedStyle(elem);
    return style.display !== 'none' && style.visibility !== 'hidden' && elem.offsetWidth > 0;
  }

  // --- Check if container has active loading spinners ---
  function isContainerBusy(container) {
    if (!container) return false;
    const spinner = container.querySelector(
      '.fui-Spinner, .ms-Spinner, [role="progressbar"], [aria-busy="true"], .loading-indicator',
    );
    return spinner && isElementVisible(spinner);
  }

  // --- Smart Adaptive Waiting: Polls rapidly (60ms) until target element is ready ---
  async function waitUntilReady(checkFn, timeoutMs = 12000, intervalMs = 60) {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      if (state.shouldStop) return null;
      while (state.isPaused && !state.shouldStop) {
        await sleep(150);
      }

      let el = null;
      if (typeof checkFn === 'function') {
        el = checkFn();
      } else {
        el = document.querySelector(checkFn);
      }

      if (el && isElementVisible(el)) {
        // Ensure no active loading spinner blocking the target container
        const parentModal = el.closest('[role="dialog"], .ms-Modal, #meetingOptionsHeader');
        if (!isContainerBusy(parentModal)) {
          return el;
        }
      }
      await sleep(intervalMs);
    }

    // Fallback if timeout: return element if visible even if busy flag lingers
    const fallbackEl = typeof checkFn === 'function' ? checkFn() : document.querySelector(checkFn);
    return fallbackEl && isElementVisible(fallbackEl) ? fallbackEl : null;
  }

  // --- Wait until an element is completely removed from DOM ---
  async function waitUntilGone(selectorOrFn, timeoutMs = 4000) {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      let el = typeof selectorOrFn === 'function' ? selectorOrFn() : document.querySelector(selectorOrFn);
      if (!el || !isElementVisible(el)) return true;
      await sleep(50);
    }
    return false;
  }

  // --- Simulate Real Mouse Click Sequence ---
  function simulateClick(elem) {
    if (!elem) return;
    try {
      elem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      elem.focus?.();
    } catch (e) {}

    elem.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, view: window }));
    elem.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    elem.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, cancelable: true, view: window }));
    elem.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    elem.click();
  }

  // --- Calendar Sessions Discovery (Language-Agnostic) ---
  function findCalendarSessions() {
    const elements = Array.from(document.querySelectorAll('[data-calitemid]'));
    const uniqueMap = new Map();

    elements.forEach((parentEl) => {
      const id = parentEl.getAttribute('data-calitemid');
      if (!id || uniqueMap.has(id)) return;

      const buttonEl = parentEl.querySelector('[role="button"]') || parentEl;
      const title = buttonEl.getAttribute('title') || buttonEl.getAttribute('aria-label') || 'حصة بدون عنوان';

      // Support both Arabic comma '،' and standard comma ',' across all languages
      const parts = title.split(/[،,]/);
      const cleanTitle = parts[0] ? parts[0].replace(/\n.*$/, '').trim() : 'حصة دراسية';
      const timeInfo = parts[1] ? parts[1].trim() : '';

      uniqueMap.set(id, {
        id,
        parentEl,
        buttonEl,
        fullTitle: title,
        title: cleanTitle,
        time: timeInfo,
        status: 'pending',
      });
    });

    if (uniqueMap.size === 0) {
      const fallbackButtons = Array.from(
        document.querySelectorAll(
          '.calendar-SelectionStyles-resizeBoxParent div[role="button"], ' +
            'div[data-calitemid], ' +
            'div[role="button"][aria-description*="Shift F10"], ' +
            'div[role="button"][aria-label*="Online meeting"], ' +
            'div[role="button"][aria-label*="اجتماع عبر الإنترنت"], ' +
            'div[role="button"][aria-label*="Teams"], ' +
            'div[role="button"][aria-label*="reunión"], ' +
            'div[role="button"][aria-label*="besprechung"], ' +
            'div[role="button"][aria-label*="réunion"], ' +
            'div[role="button"][aria-label*="toplantı"]',
        ),
      );

      fallbackButtons.forEach((btn, idx) => {
        const title = btn.getAttribute('title') || btn.getAttribute('aria-label') || `حصة ${idx + 1}`;
        const parts = title.split(/[،,]/);
        const cleanTitle = parts[0] ? parts[0].trim() : `حصة ${idx + 1}`;
        const timeInfo = parts[1] ? parts[1].trim() : '';
        const id = `fallback_${idx}`;
        uniqueMap.set(id, {
          id,
          parentEl: btn,
          buttonEl: btn,
          fullTitle: title,
          title: cleanTitle,
          time: timeInfo,
          status: 'pending',
        });
      });
    }

    return Array.from(uniqueMap.values());
  }

  // --- Language-Agnostic Finder for Edit Button in Peek Callout ---
  function findEditButtonInPeek(peek) {
    const container = peek || document.querySelector('[data-app-section="CalendarItemPeek"], .ms-Callout');
    if (!container) return null;

    // 1. Fluent UI icon attribute: data-icon-name="Edit"
    const iconBtn = container
      .querySelector('button:has([data-icon-name="Edit"]), [data-icon-name="Edit"]')
      ?.closest('button');
    if (iconBtn && isElementVisible(iconBtn)) return iconBtn;

    const allButtons = Array.from(container.querySelectorAll('button'));

    // 2. Icon glyph check (\ue70f is Fluent UI Edit glyph )
    const glyphBtn = allButtons.find(
      (b) => isElementVisible(b) && (b.innerHTML.includes('\ue70f') || b.textContent.includes('\ue70f')),
    );
    if (glyphBtn) return glyphBtn;

    // 3. Command bar primary command (in Teams Peek, Edit is structurally the first action button in the command bar)
    const primaryCmdBtn = container.querySelector(
      '.ms-CommandBar-primaryCommand .ms-OverflowSet-item:first-child button, .ms-CommandBar button:first-of-type',
    );
    if (primaryCmdBtn && isElementVisible(primaryCmdBtn)) return primaryCmdBtn;

    // 4. Multilingual text / aria-label / name regex
    const editRegex = /^(تحرير|edit|modifier|bearbeiten|editar|modifica|düzenle|изменить|ред\.|编辑|編集)$/i;
    const textBtn = allButtons.find((b) => {
      if (!isElementVisible(b)) return false;
      const name = (b.getAttribute('name') || '').trim();
      const aria = (b.getAttribute('aria-label') || '').trim();
      const title = (b.getAttribute('title') || '').trim();
      const txt = (b.textContent || '').trim();
      return editRegex.test(name) || editRegex.test(aria) || editRegex.test(title) || editRegex.test(txt);
    });
    if (textBtn) return textBtn;

    return null;
  }

  // --- Global Finder for Options Button (100% Language-Agnostic) ---
  function findOptionsButton() {
    // 1. MUST be inside the event editor container / modal (never search whole page to avoid sidebar "مزيد من الخيارات")
    const editor = document.querySelector('.ms-Modal, [data-app-section="EventForm"], div[role="dialog"]');
    if (!editor) return null;

    // Helper: exclude generic "More options" / overflow buttons
    function isGenuineMeetingOptions(btn) {
      if (!isElementVisible(btn)) return false;
      if (btn.hasAttribute('data-overflow-menu') || btn.querySelector('[data-icon-name="More"]'))
        return false;
      const aria = (btn.getAttribute('aria-label') || '').trim();
      const title = (btn.getAttribute('title') || '').trim();
      const tooltip = (btn.getAttribute('tooltip') || '').trim();
      const rejectRegex = /^(?:مزيد من الخيارات|خيارات إضافية|more options|more actions)$/i;
      if (rejectRegex.test(aria) || rejectRegex.test(title) || rejectRegex.test(tooltip)) return false;
      return true;
    }

    const modalBtns = Array.from(editor.querySelectorAll('button')).filter(isGenuineMeetingOptions);

    // 1. Icon font glyph check (\uf6b2 or \uf6a9 are the Teams Meeting Options glyphs  / )
    const glyphBtn = modalBtns.find((b) => {
      const html = b.innerHTML;
      return html.includes('\uf6b2') || html.includes('\uf6a9');
    });
    if (glyphBtn) return glyphBtn;

    // 2. Icon data attribute
    const iconBtn = editor
      .querySelector('button:has([data-icon-name="MeetingOptions"]), [data-icon-name="MeetingOptions"]')
      ?.closest('button');
    if (iconBtn && isGenuineMeetingOptions(iconBtn)) return iconBtn;

    // 3. Proximity to Online Meeting toggle switch inside event form
    const switchEl = editor.querySelector(
      '.fui-Switch input[id*="switch"], ' +
        '.fui-Switch input[aria-label*="Teams"], ' +
        '[data-app-section="EventForm"] .fui-Switch input',
    );
    if (switchEl) {
      const switchParent =
        switchEl.closest('.ms-Modal, [role="dialog"], [data-app-section="EventForm"], form') ||
        switchEl.parentElement?.parentElement?.parentElement;
      if (switchParent) {
        const nearbyBtns = Array.from(switchParent.querySelectorAll('button')).filter(
          isGenuineMeetingOptions,
        );
        const nearbyOptBtn = nearbyBtns.find((b) => {
          const html = b.innerHTML;
          const a = b.getAttribute('aria-label') || '';
          const t = (b.textContent || '').trim();
          return (
            html.includes('\uf6b2') ||
            html.includes('\uf6a9') ||
            /meeting.*option|خيارات الاجتماع|^الخيارات$/i.test(a) ||
            t === 'الخيارات' ||
            t === 'Options'
          );
        });
        if (nearbyOptBtn) return nearbyOptBtn;
      }
    }

    // 4. Multilingual aria-label / title / tooltip regex (strictly meeting options or exact "الخيارات")
    const optAriaRegex =
      /(?:خيارات الاجتماع|^الخيارات$|meeting.*option|online.*meeting.*option|opciones de reunión|besprechungsoptionen|toplantı seçenekleri|настройки собрания|会议选项|会議のオプション)/i;
    let btn = modalBtns.find((b) => {
      const aria = (b.getAttribute('aria-label') || '').trim();
      const title = (b.getAttribute('title') || '').trim();
      const tooltip = (b.getAttribute('tooltip') || '').trim();
      const txt = (b.textContent || '').trim();
      return (
        optAriaRegex.test(aria) ||
        optAriaRegex.test(title) ||
        optAriaRegex.test(tooltip) ||
        txt === 'الخيارات' ||
        txt === 'Options'
      );
    });
    if (btn) return btn;

    return null;
  }

  // --- Global Finder for Apply Button (100% Language-Agnostic) ---
  function findApplyButton() {
    // 1. Structural Match: In Meeting Options panel, the Apply button is the SOLE action button in the footer below <main>
    const optionsContainer =
      document
        .getElementById('meetingOptionsHeader')
        ?.closest('[role="dialog"], .ms-Modal, [role="document"], body') || document.body;
    const footerApplyBtn = optionsContainer.querySelector(
      'main ~ div button.fui-Button, main + div button.fui-Button, ' +
        'div[class*="___ukf1cd0"] button, div[class*="___3ppudn0"] button, ' +
        'main ~ div button, main + div button',
    );
    if (footerApplyBtn && isElementVisible(footerApplyBtn)) return footerApplyBtn;

    // 2. Multilingual aria-label / title / text match
    const applyRegex =
      /^(تطبيق|apply|aplicar|appliquer|übernehmen|uygula|применить|应用|適用|toepassen|applicare|tilføj|använd)$/i;
    const allButtons = Array.from(optionsContainer.querySelectorAll('button'));
    let btn = allButtons.find((b) => {
      if (!isElementVisible(b)) return false;
      const text = (b.textContent || '').trim();
      const label = (b.getAttribute('aria-label') || '').trim();
      const title = (b.getAttribute('title') || '').trim();
      return applyRegex.test(text) || applyRegex.test(label) || applyRegex.test(title);
    });
    if (btn) return btn;

    // 3. Fallback: Search globally if container query was constrained
    const globalBtns = Array.from(document.querySelectorAll('button.fui-Button, button'));
    btn = globalBtns.find((b) => {
      if (!isElementVisible(b)) return false;
      const text = (b.textContent || '').trim();
      const label = (b.getAttribute('aria-label') || '').trim();
      return applyRegex.test(text) || applyRegex.test(label);
    });
    return btn || null;
  }

  // --- Check if Apply Button is in Disabled / Saved state ---
  function isApplyButtonDisabled(btn) {
    if (!btn) return true;
    return (
      btn.disabled === true || btn.hasAttribute('disabled') || btn.getAttribute('aria-disabled') === 'true'
    );
  }

  // --- Generic Language-Agnostic Modal Close Finder ---
  function findModalCloseButton(container = document) {
    if (!container) return null;

    // 1. Icon with data-icon-name DismissRegular / Dismiss / Cancel
    const iconBtn = container
      .querySelector('button i[data-icon-name*="Dismiss"], button i[data-icon-name*="Cancel"]')
      ?.closest('button');
    if (iconBtn && isElementVisible(iconBtn)) return iconBtn;

    // 2. Glyph check: \uf369 () or \ue6c3 ()
    const allBtns = Array.from(container.querySelectorAll('button'));
    const glyphBtn = allBtns.find(
      (b) => isElementVisible(b) && (b.innerHTML.includes('\uf369') || b.innerHTML.includes('\ue6c3')),
    );
    if (glyphBtn) return glyphBtn;

    // 3. ms-Button--icon in modal header
    const modalIconBtn = container.querySelector(
      '.ms-Modal button.ms-Button--icon, button.root-220, button[class*="close-button"]',
    );
    if (modalIconBtn && isElementVisible(modalIconBtn)) return modalIconBtn;

    // 4. Multilingual aria-label / title
    const closeRegex =
      /^(إغلاق|close|fermer|schließen|cerrar|fechar|kapat|закрыть|关闭|閉じる|dismiss|cancel)$/i;
    const namedBtn = allBtns.find((b) => {
      if (!isElementVisible(b)) return false;
      const aria = (b.getAttribute('aria-label') || '').trim();
      const title = (b.getAttribute('title') || '').trim();
      return closeRegex.test(aria) || closeRegex.test(title);
    });
    if (namedBtn) return namedBtn;

    return null;
  }

  // --- Language-Agnostic Close Button for Meeting Options Header ---
  function findOptionsCloseButton() {
    const header = document.getElementById('meetingOptionsHeader');
    if (header) {
      // 1. Known Fluent UI class for header close button
      const classBtn = header.querySelector('button.___1i6yud8, button[class*="___1i6yud8"]');
      if (classBtn && isElementVisible(classBtn)) return classBtn;

      // 2. Structurally the last button in the header
      const headerBtns = Array.from(header.querySelectorAll('button'));
      const lastBtn = headerBtns[headerBtns.length - 1];
      if (lastBtn && isElementVisible(lastBtn)) return lastBtn;
    }

    // 3. Fallback: Close button in options dialog
    const optDialog =
      document.getElementById('meetingOptionsHeader')?.closest('[role="dialog"], .ms-Modal, body') ||
      document.body;
    return findModalCloseButton(optDialog);
  }

  // --- Language-Agnostic Discard Button in Event Form ---
  function findDiscardButtonInEventForm(eventForm) {
    if (!eventForm) return null;
    const discardRegex = /(?:تجاهل|discard|abandonner|verwerfen|descartar|atla|отклонить|放弃|破棄)/i;
    return (
      Array.from(eventForm.querySelectorAll('button')).find((b) => {
        const text = (b.textContent || '').trim();
        const aria = (b.getAttribute('aria-label') || '').trim();
        return discardRegex.test(text) || discardRegex.test(aria);
      }) || null
    );
  }

  // --- Check for Unsaved Changes Warning Dialog (Language-Agnostic) ---
  function findUnsavedChangesDialog() {
    const dialogs = Array.from(
      document.querySelectorAll(
        '[role="dialog"], [role="alertdialog"], .ms-Dialog, .fui-DialogSurface, .ms-Modal',
      ),
    );
    const unsavedRegex =
      /(?:غير محفوظة|تجاهل عمليات التحرير|unsaved changes|discard edits|enregistrées|ungespeicherte|sin guardar|não salvas|kaydedilmemiş|несохранен|未保存)/i;
    return dialogs.find((d) => {
      if (!isElementVisible(d)) return false;
      const text = (d.textContent || '').trim();
      if (unsavedRegex.test(text)) return true;
      if (d.getAttribute('role') === 'alertdialog') {
        const btns = Array.from(d.querySelectorAll('button'));
        if (btns.length >= 2) {
          const discardRegex = /(?:تجاهل|discard|abandonner|verwerfen|descartar)/i;
          if (btns.some((b) => discardRegex.test(b.textContent || ''))) return true;
        }
      }
      return false;
    });
  }

  // --- Handle Unsaved Changes Dialog Safely (Clicks "متابعة التحرير" / "Continue editing") ---
  async function handleUnsavedChangesIfPresent() {
    const unsavedDialog = findUnsavedChangesDialog();
    if (!unsavedDialog) return false;

    logMessage('🛡️ تنبيه "التغييرات غير محفوظة"! النقر فوراً على "متابعة التحرير"...');
    const buttons = Array.from(unsavedDialog.querySelectorAll('button'));

    // Target "Continue editing" / "متابعة التحرير"
    const continueRegex = /(?:متابعة|continue|keep|poursuivre|weiter|continuar|devam|продолж|继续|続ける)/i;
    const discardRegex = /(?:تجاهل|discard|abandonner|verwerfen|descartar|atla|отклонить|放弃|破棄)/i;

    // 1. Explicit continue button
    let continueBtn = buttons.find((b) => {
      const t = (b.textContent || '').trim();
      const aria = (b.getAttribute('aria-label') || '').trim();
      return (continueRegex.test(t) || continueRegex.test(aria)) && !discardRegex.test(t);
    });

    // 2. Fallback: Secondary button in dialog (the non-destructive one)
    if (!continueBtn && buttons.length >= 2) {
      continueBtn = buttons.find((b) => {
        const t = (b.textContent || '').trim();
        return !discardRegex.test(t) && !b.classList.contains('fui-Button--danger');
      });
    }

    if (continueBtn) {
      simulateClick(continueBtn);
      await sleep(300);
      logMessage('✓ تم النقر على "متابعة التحرير" لضمان عدم ضياع التغييرات.');
      return true;
    }
    return false;
  }

  // --- Wait and Guarantee Save Completion before proceeding ---
  async function waitForSaveToComplete(initialApplyBtn, timeoutMs = 15000) {
    logMessage('⏳ جاري حفظ الإعدادات في السيرفر وانتظار اكتمال التحميل...');
    const startTime = Date.now();

    // Give Teams UI time to show spinner and initiate background network call
    await sleep(350);

    let saveCompleted = false;

    while (Date.now() - startTime < timeoutMs) {
      if (state.shouldStop) return false;

      // 1. Check if the unsaved prompt appeared:
      const handled = await handleUnsavedChangesIfPresent();
      if (handled) {
        await sleep(300);
        const curApply = findApplyButton();
        if (curApply && !isApplyButtonDisabled(curApply)) {
          logMessage('🔄 إعادة الضغط على "تطبيق"...');
          simulateClick(curApply);
          await sleep(500);
          continue;
        }
      }

      // 2. Check the latest apply button in DOM
      const applyBtn = findApplyButton() || initialApplyBtn;

      // 3. Check for spinners inside apply button or options dialog
      const btnHasSpinner = applyBtn
        ? applyBtn.querySelector('.fui-Spinner, .ms-Spinner, [role="progressbar"], svg.fui-Spinner') ||
          applyBtn.getAttribute('aria-busy') === 'true'
        : false;

      const modalContainer =
        applyBtn?.closest('[role="dialog"], .ms-Modal, #meetingOptionsHeader') ||
        document.getElementById('meetingOptionsHeader')?.parentElement;
      const modalBusy = isContainerBusy(modalContainer);

      const btnIsDisabled = isApplyButtonDisabled(applyBtn);

      // Save is complete when:
      // - Button has returned to disabled state (no more unsaved/dirty changes)
      // - Neither the button nor the container has active loading spinners/aria-busy
      // - No unsaved changes dialog is open
      if (btnIsDisabled && !btnHasSpinner && !modalBusy && !findUnsavedChangesDialog()) {
        saveCompleted = true;
        break;
      }

      await sleep(100);
    }

    if (saveCompleted) {
      logMessage('✅ تم تأكيد اكتمال الحفظ بنجاح.');
    } else {
      logMessage('ℹ️ تم انتهاء مهلة فحص الحفظ، التحقق النهائي قبل الإغلاق...');
    }

    // Safety settle time to ensure React state has completely synced
    await sleep(350);
    return saveCompleted;
  }

  // --- Clear Visual Highlights from Calendar Elements ---
  function clearAllHighlights() {
    document.querySelectorAll('.twc-highlight-active, .twc-highlight-done').forEach((el) => {
      el.classList.remove('twc-highlight-active', 'twc-highlight-done');
    });
  }

  // --- Find Recurring Event Menu Item (100% Language-Agnostic) ---
  function findRecurringMenuItem() {
    // Auto-dismiss unwanted calendar folder / group context menu if detected
    const unwantedMenu = document.querySelector('.ms-ContextualMenu, [role="menu"]');
    if (unwantedMenu && isElementVisible(unwantedMenu)) {
      const text = (unwantedMenu.textContent || '').trim();
      if (
        text.includes('مجموعة تقويمات') ||
        text.includes('ترتيب حسب الاسم') ||
        text.includes('إضافة مجلد') ||
        text.includes('تحريك لأعلى')
      ) {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
        );
        return null;
      }
    }

    const menu = document.querySelector('[role="menu"], .fui-MenuPopover, .ms-ContextualMenu');
    if (!menu) return null;

    const items = Array.from(menu.querySelectorAll('[role="menuitem"], .fui-MenuItem, button')).filter(
      isElementVisible,
    );
    if (items.length === 0) return null;

    // 1. Match single occurrence keywords across languages
    const occRegex =
      /(?:هذا الحدث|تحرير هذا الحدث|المثيل|فردي|just this|this occurrence|this event|cette occurrence|cet événement|dieses ereignis|solo questo|esta repetición|só esta|bu etkinlik|этот сеанс|仅此|このイベント)/i;
    const matched = items.find(
      (el) => occRegex.test(el.textContent || '') || occRegex.test(el.getAttribute('aria-label') || ''),
    );
    if (matched) return matched;

    // 2. Only if the menu explicitly contains a series option ("سلسلة" / "series"), then items[0] is the occurrence
    const seriesRegex = /(?:سلسلة|series|série|serie|dizi|сери|系列|シリーズ)/i;
    const hasSeriesOption = items.some(
      (el) => seriesRegex.test(el.textContent || '') || seriesRegex.test(el.getAttribute('aria-label') || ''),
    );
    if (hasSeriesOption) {
      return items[0];
    }

    return null;
  }

  // --- Clean Calendar Slate before starting next session ---
  async function cleanupCalendarState() {
    try {
      await handleUnsavedChangesIfPresent();
      await closeOptionsSafely();
      await closeModalSafely();

      // Dismiss lingering peek callouts, contextual menus, or popovers
      const lingering = document.querySelector(
        '.ms-Callout, [data-app-section="CalendarItemPeek"], .ms-ContextualMenu, [role="menu"]',
      );
      if (lingering && isElementVisible(lingering)) {
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
        );
        await sleep(150);
      }
    } catch (e) {}
  }

  // --- Robust Toggle Switch Helper for React Fluent UI ---
  async function toggleSwitchToOff(inputEl, labelName) {
    if (!inputEl) {
      logMessage(`⚠️ لم يتم العثور على مفتاح ${labelName}`);
      return false;
    }

    const isCurrentlyOn = inputEl.checked || inputEl.getAttribute('aria-checked') === 'true';
    if (!isCurrentlyOn) {
      logMessage(`✓ ${labelName} معطل مسبقاً.`);
      return false;
    }

    logMessage(`🔄 إيقاف ${labelName}...`);

    // 1. Click input directly
    simulateClick(inputEl);
    await sleep(80);

    // 2. If still on, click parent container
    let isStillOn = inputEl.checked || inputEl.getAttribute('aria-checked') === 'true';
    if (isStillOn) {
      const container = inputEl.closest('.fui-Switch') || inputEl.parentElement;
      if (container) {
        simulateClick(container);
        await sleep(80);
      }
    }

    // 3. If still on, click indicator
    isStillOn = inputEl.checked || inputEl.getAttribute('aria-checked') === 'true';
    if (isStillOn) {
      const indicator = inputEl.parentElement?.querySelector('.fui-Switch__indicator');
      if (indicator) {
        simulateClick(indicator);
        await sleep(80);
      }
    }

    // 4. Fallback React setter
    isStillOn = inputEl.checked || inputEl.getAttribute('aria-checked') === 'true';
    if (isStillOn) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'checked')?.set;
      if (setter) setter.call(inputEl, false);
      inputEl.checked = false;
      inputEl.setAttribute('aria-checked', 'false');
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(80);
    }

    const isNowOff = !(inputEl.checked || inputEl.getAttribute('aria-checked') === 'true');
    if (isNowOff) {
      logMessage(`✓ تم إيقاف ${labelName}.`);
      return true;
    } else {
      logMessage(`⚠️ تعذر تأكيد إيقاف ${labelName}.`);
      return false;
    }
  }

  // --- Navigate to Participation Tab & Section (100% Language-Agnostic) ---
  async function navigateToParticipation() {
    logMessage('📑 الانتقال إلى تبويب وقسم "المشاركة"...');

    // 1. Find the PARTICIPATION tab button
    // value="PARTICIPATION" is a fixed internal constant in Microsoft Teams React across all languages
    let partTab = document.querySelector(
      'button[value="PARTICIPATION"], [role="tab"][value="PARTICIPATION"]',
    );
    if (!partTab) {
      const tablist = document.querySelector('[role="tablist"], .fui-TabList');
      if (tablist) {
        const tabs = Array.from(tablist.querySelectorAll('[role="tab"], .fui-Tab, button'));
        const partRegex =
          /(?:PARTICIPATION|المشاركة|participación|teilnahme|partecipazione|participação|katılım|участие|参与|参加)/i;
        partTab = tabs.find((el) => {
          const val = (el.getAttribute('value') || '').toUpperCase();
          const txt = (el.textContent || '').trim();
          return val === 'PARTICIPATION' || partRegex.test(txt);
        });
        if (!partTab && tabs.length >= 4) {
          partTab = tabs[3]; // Structurally the 4th tab is Participation
        }
      }
    }

    if (partTab) {
      logMessage('👆 النقر على تبويب "المشاركة"...');
      simulateClick(partTab);
      const contentSpan = partTab.querySelector('.fui-Tab__content') || partTab.querySelector('span');
      if (contentSpan && contentSpan !== partTab) {
        simulateClick(contentSpan);
      }
      await sleep(250);
    } else {
      logMessage('ℹ️ جاري التمرير المباشر لأسفل إلى قسم "المشاركة"...');
    }

    // 2. Wait adaptively for the participation controls / section to be present in DOM
    const partSection = await waitUntilReady(
      () => {
        return (
          document.getElementById('PARTICIPATION') ||
          document.getElementById('AttendeeRestrictions') ||
          document.getElementById('AttendeeRestrictions_DisableAudio') ||
          document.querySelector('[data-tid="AttendeeRestrictions_DisableAudio"]')
        );
      },
      5000,
      60,
    );

    if (partSection) {
      try {
        partSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) {
        partSection.scrollIntoView(true);
      }

      // Also ensure parent scrollable container scrolls if needed
      let parent = partSection.parentElement;
      while (parent && parent !== document.body) {
        const style = window.getComputedStyle(parent);
        const overflowY = style.overflowY;
        if (overflowY === 'auto' || overflowY === 'scroll') {
          try {
            const targetTop =
              partSection.getBoundingClientRect().top - parent.getBoundingClientRect().top + parent.scrollTop;
            parent.scrollTo({ top: Math.max(0, targetTop - 20), behavior: 'smooth' });
          } catch (e) {}
          break;
        }
        parent = parent.parentElement;
      }
      await sleep(250);
      logMessage('✓ تم التمرير إلى قسم "المشاركة".');
    } else {
      logMessage('⚠️ تعذر العثور على قسم "المشاركة" للتمرير إليه.');
    }
  }

  // --- Process Single Session (Intelligent Adaptive Execution) ---
  async function processSingleSession(session, index, total) {
    updateSessionStatus(session.id, 'processing', `جاري المعالجة... (${index + 1}/${total})`);
    logMessage(`⚡ بدأ ضبط: "${session.title}" (${session.time || 'الحصة ' + (index + 1)})`);

    // التأكد من نظافة التقويم وإغلاق أي نوافذ عالقة من الحصة السابقة
    await cleanupCalendarState();
    await sleep(150);

    const highlightTarget = session.buttonEl || session.parentEl;
    if (highlightTarget) {
      highlightTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
      highlightTarget.classList.add('twc-highlight-active');
    }

    await sleep(150);

    // 1. Click session on calendar
    simulateClick(highlightTarget);

    // 2. Wait adaptively for Peek Callout and Edit button (100% language-agnostic)
    logMessage(`🔍 بانتظار نافذة المعاينة وزر التحرير...`);
    let editBtn = null;
    const startWaitEdit = Date.now();
    let reClickedTarget = false;

    while (Date.now() - startWaitEdit < 7000) {
      if (state.shouldStop) return;

      editBtn = findEditButtonInPeek();
      if (editBtn && isElementVisible(editBtn)) break;

      // Check if recurring menu item already popped up!
      const rec = findRecurringMenuItem();
      if (rec) {
        logMessage(`🔄 اختيار سريع للحدث: "${rec.textContent.trim()}"...`);
        simulateClick(rec);
        await sleep(250);
      }

      // Retry clicking the session if peek callout hasn't opened after 2.5s
      if (Date.now() - startWaitEdit > 2500 && !reClickedTarget) {
        logMessage(`🔄 إعادة النقر على الحصة لتنشيطها...`);
        simulateClick(highlightTarget);
        reClickedTarget = true;
      }

      await sleep(70);
    }

    if (!editBtn) {
      logMessage(`🔄 محاولة الفتح بالنقر المزدوج على الحصة...`);
      highlightTarget.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }),
      );
    } else {
      await sleep(100);
      simulateClick(editBtn);
      logMessage(`✓ تم النقر على "تحرير".`);
    }

    // 3 & 4. Wait adaptively for Options ("الخيارات") button to appear & continuously handle recurring series prompt
    logMessage(`🔍 بانتظار تحميل واجهة الحصة وزر "الخيارات"...`);

    let optionsBtn = null;
    const startWaitOptions = Date.now();
    let reClickedEdit = false;

    while (Date.now() - startWaitOptions < 14000) {
      if (state.shouldStop) return;

      // فحص متواصل لقائمة الأحداث المتكررة (مثل "هذا الحدث" / "تحرير هذا الحدث")
      const recurringItem = findRecurringMenuItem();
      if (recurringItem) {
        logMessage(`🔄 حدث متكرر: اختيار "${recurringItem.textContent.trim()}"...`);
        simulateClick(recurringItem);
        await sleep(350);
      }

      optionsBtn = findOptionsButton();
      if (optionsBtn) {
        const editorContainer = optionsBtn.closest('[role="dialog"], .ms-Modal, body');
        if (!isContainerBusy(editorContainer)) {
          break; // Ready!
        }
      }

      // Self-healing: if 3.5s passed and Peek callout is still stuck, re-click edit
      if (Date.now() - startWaitOptions > 3500 && !reClickedEdit) {
        const stillPeekBtn = findEditButtonInPeek();
        if (stillPeekBtn && isElementVisible(stillPeekBtn)) {
          logMessage(`🔄 إعادة محاولة النقر على زر التحرير...`);
          simulateClick(stillPeekBtn);
          reClickedEdit = true;
          await sleep(250);
        }
      }

      await sleep(70);
    }

    if (!optionsBtn) {
      await closeModalSafely();
      throw new Error('لم يتم العثور على زر "الخيارات" في تفاصيل الحصة');
    }

    await sleep(150);
    simulateClick(optionsBtn);
    logMessage(`✓ تم النقر على "الخيارات". بانتظار فتح لوحة إعدادات الاجتماع...`);

    // 5. Wait adaptively for Meeting Options Panel to render with self-healing retry
    let optionsPanel = null;
    const startWaitPanel = Date.now();
    let reClickedOptions = false;

    while (Date.now() - startWaitPanel < 12000) {
      if (state.shouldStop) return;

      optionsPanel =
        document.getElementById('meetingOptionsHeader') ||
        document.querySelector('button[value="PARTICIPATION"]') ||
        document.getElementById('AttendeeRestrictions') ||
        document.getElementById('AttendeeRestrictions_DisableAudio') ||
        document.querySelector('div[id="PARTICIPATION"]');
      if (optionsPanel && isElementVisible(optionsPanel)) {
        break;
      }

      // Self-healing: if 3.5s passed and optionsPanel hasn't opened, re-click optionsBtn
      if (Date.now() - startWaitPanel > 3500 && !reClickedOptions) {
        const retryBtn = findOptionsButton();
        if (retryBtn && isElementVisible(retryBtn)) {
          logMessage(`🔄 إعادة محاولة النقر على زر "الخيارات"...`);
          simulateClick(retryBtn);
          reClickedOptions = true;
          await sleep(300);
        }
      }

      await sleep(80);
    }

    if (!optionsPanel) {
      await closeOptionsSafely();
      await closeModalSafely();
      throw new Error('لم تفتح لوحة خيارات الاجتماع');
    }

    // الانتقال التلقائي الفوري لتبويب وقسم "المشاركة" والتمرير لأسفل
    await navigateToParticipation();

    // Brief settle wait for controls
    await sleep(200);
    let changedCount = 0;

    // A. Microphone
    if (state.settings.disableMic) {
      const micInput = await waitUntilReady(
        () => {
          return (
            document.getElementById('AttendeeRestrictions_DisableAudio') ||
            document.querySelector('[data-tid="AttendeeRestrictions_DisableAudio"]')
          );
        },
        3000,
        50,
      );

      if (micInput) {
        try {
          micInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {}
      }
      const toggled = await toggleSwitchToOff(micInput, 'الميكروفون');
      if (toggled) changedCount++;
    }

    // B. Camera
    if (state.settings.disableCamera) {
      const camInput = await waitUntilReady(
        () => {
          return (
            document.getElementById('AttendeeRestrictions_DisableVideo') ||
            document.querySelector('[data-tid="AttendeeRestrictions_DisableVideo"]')
          );
        },
        2000,
        50,
      );

      if (camInput) {
        try {
          camInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {}
      }
      const toggled = await toggleSwitchToOff(camInput, 'الكاميرا');
      if (toggled) changedCount++;
    }

    // C. Reactions
    if (state.settings.disableReactions) {
      const reactionsInput = await waitUntilReady(
        () => {
          return (
            document.getElementById('AllowTeamsMeetingReactions') ||
            document.querySelector('[data-tid="AllowTeamsMeetingReactions"]')
          );
        },
        2000,
        50,
      );

      if (reactionsInput) {
        try {
          reactionsInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {}
      }
      const toggled = await toggleSwitchToOff(reactionsInput, 'التفاعلات');
      if (toggled) changedCount++;
    }

    // D. Meeting Chat
    if (state.settings.disableChat) {
      const chatBtn = await waitUntilReady(
        () => {
          return (
            document.getElementById('AllowMeetingChat') ||
            document.querySelector('[data-tid="AllowMeetingChat"]')
          );
        },
        2000,
        50,
      );

      if (chatBtn) {
        try {
          chatBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {}
        const currentVal = (chatBtn.getAttribute('value') || chatBtn.textContent || '').trim();
        const currentCid = chatBtn.getAttribute('data-cid') || '';
        const enabledRegex = /(?:Enabled|تشغيل|activé|aktiviert|activado|abilitato|etkin|включ|已启用|有効)/i;
        const disabledRegex =
          /(?:Disabled|Off|إيقاف|معطّل|désactivé|deaktiviert|desactivado|disattivato|kapalı|отключ|已禁用|無効)/i;

        if (
          currentCid === 'Enabled' ||
          enabledRegex.test(currentVal) ||
          (!disabledRegex.test(currentVal) && currentCid !== 'Disabled')
        ) {
          logMessage(`💬 فتح قائمة الدردشة...`);
          simulateClick(chatBtn);

          // Fast poll for the disabled option
          const optionEl = await waitUntilReady(
            () => {
              const options = Array.from(
                document.querySelectorAll('[role="option"], .fui-Option, .fui-Dropdown__listbox div'),
              );
              return options.find((opt) => {
                const text = (opt.textContent || '').trim();
                const cid = opt.getAttribute('data-cid') || '';
                const tid = opt.getAttribute('data-tid') || '';
                return cid === 'Disabled' || tid.includes('Disabled') || disabledRegex.test(text);
              });
            },
            3000,
            50,
          );

          if (optionEl) {
            simulateClick(optionEl);
            logMessage(`💬 تم إيقاف الدردشة.`);
            changedCount++;
            await sleep(150);
          } else {
            simulateClick(chatBtn); // close dropdown
          }
        } else {
          logMessage(`💬 الدردشة متوقفة مسبقاً.`);
        }
      }
    }

    // 6. Fast Adaptive Wait for Apply ("تطبيق") Button to be enabled
    logMessage(`🔍 بانتظار زر "تطبيق"...`);

    let applyBtn = null;
    const startWaitApply = Date.now();
    while (Date.now() - startWaitApply < 4000) {
      applyBtn = findApplyButton();
      if (applyBtn) {
        try {
          applyBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (e) {}
        const isDisabled =
          applyBtn.disabled ||
          applyBtn.getAttribute('aria-disabled') === 'true' ||
          applyBtn.hasAttribute('disabled');
        if (!isDisabled) break;
      }
      await sleep(60);
    }

    applyBtn = findApplyButton();
    if (applyBtn) {
      try {
        applyBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) {}
      const isDisabled = isApplyButtonDisabled(applyBtn);
      if (!isDisabled || changedCount > 0) {
        logMessage(`💾 حفظ الإعدادات عبر زر "تطبيق"...`);
        if (applyBtn.disabled) applyBtn.disabled = false;
        simulateClick(applyBtn);

        logMessage(`✅ تم الضغط على زر "تطبيق" بنجاح.`);

        // Wait intelligently and guarantee save is 100% complete in background
        await waitForSaveToComplete(applyBtn);
        updateSessionStatus(session.id, 'done', t('statusDone', 'تم الحفظ والتطبيق ✓'));
      } else {
        logMessage(`ℹ️ ${t('statusSkipped', 'مضبوطة مسبقاً')}`);
        updateSessionStatus(session.id, 'skipped', t('statusSkipped', 'مضبوطة مسبقاً'));
      }
    } else {
      logMessage(`⚠️ لم يتم العثور على زر "تطبيق"!`);
    }

    // 7. Close Meeting Options Dialog & wait until gone
    await closeOptionsSafely();
    await waitUntilGone('#meetingOptionsHeader', 2500);

    // 8. Close Event Editor Modal & wait until gone
    await closeModalSafely();
    await waitUntilGone('.ms-Modal', 2500);

    if (highlightTarget) {
      highlightTarget.classList.remove('twc-highlight-active');
      highlightTarget.classList.add('twc-highlight-done');
      highlightTarget.setAttribute('data-twc-label', t('badgeDoneLabel', '✓ Done'));
    }

    // Very brief adaptive pause before next session
    await sleep(250);
  }

  async function closeOptionsSafely() {
    try {
      // Ensure no unsaved warning is currently blocking
      await handleUnsavedChangesIfPresent();

      const closeBtn = findOptionsCloseButton();
      if (closeBtn) {
        simulateClick(closeBtn);
        await sleep(250);
      }

      // If clicking close triggered the "التغييرات غير محفوظة" dialog:
      const handled = await handleUnsavedChangesIfPresent();
      if (handled) {
        const applyBtn = findApplyButton();
        if (applyBtn && !isApplyButtonDisabled(applyBtn)) {
          logMessage('💾 استكمال الحفظ قبل الإغلاق...');
          simulateClick(applyBtn);
          await waitForSaveToComplete(applyBtn, 8000);
        }
        const retryClose = findOptionsCloseButton();
        if (retryClose) {
          simulateClick(retryClose);
          await sleep(250);
        }
      }
    } catch (e) {}
  }

  async function closeModalSafely() {
    try {
      // If "التغييرات غير محفوظة" dialog is active, intercept with "متابعة التحرير" and NEVER discard
      const isUnsavedAlert = findUnsavedChangesDialog();
      if (isUnsavedAlert) {
        await handleUnsavedChangesIfPresent();
        return;
      }

      const modal = document.querySelector('.ms-Modal[role="document"], div[role="dialog"]');
      if (modal) {
        const closeBtn = findModalCloseButton(modal);
        if (closeBtn) {
          simulateClick(closeBtn);
          await sleep(250);
        }
      }

      // Only discard in event form if explicitly present inside EventForm container, NEVER globally
      const eventForm = document.querySelector('[data-app-section="EventForm"]');
      if (eventForm) {
        const discardBtn = findDiscardButtonInEventForm(eventForm);
        if (discardBtn) {
          simulateClick(discardBtn);
          await sleep(150);
        }
      }
    } catch (e) {}
  }

  // --- Main Runner ---
  async function runAllSessions() {
    if (state.isRunning) return;

    state.sessions = findCalendarSessions();
    if (state.sessions.length === 0) {
      alert(
        t(
          'noSessionsAlert',
          'لم يتم العثور على أي حصص في التقويم الحالي!\nتأكد من ضبط عرض التقويم على "الأسبوع" (Week View).',
        ),
      );
      return;
    }

    state.isRunning = true;
    state.isPaused = false;
    state.shouldStop = false;
    state.currentIndex = 0;
    renderWidget();
    logMessage(
      t('logStarting', `🚀 بدء الضبط الذكي السريع لـ ${state.sessions.length} حصة في الأسبوع...`, [
        String(state.sessions.length),
      ]),
    );

    let successCount = 0;
    let skipCount = 0;
    let errorCount = 0;

    for (let i = 0; i < state.sessions.length; i++) {
      if (state.shouldStop) {
        logMessage(t('logCancelled', '⏹️ تم إلغاء العملية بناءً على طلبك.'));
        break;
      }

      while (state.isPaused && !state.shouldStop) {
        logMessage(t('logPaused', '⏸️ العملية متوقفة مؤقتاً...'));
        await sleep(250);
      }
      if (state.shouldStop) break;

      state.currentIndex = i;
      const session = state.sessions[i];
      updateProgressBar(i, state.sessions.length);

      try {
        await processSingleSession(session, i, state.sessions.length);
        if (session.status === 'done') successCount++;
        if (session.status === 'skipped') skipCount++;
      } catch (err) {
        errorCount++;
        console.error(`Error processing session ${session.title}:`, err);
        logMessage(`❌ ${session.title}: ${err.message}`);
        updateSessionStatus(session.id, 'error', `${t('statusFailed', 'فشل')}: ${err.message}`);
        await closeOptionsSafely();
        await closeModalSafely();
        await sleep(500);
      }

      await sleep(200);
    }

    updateProgressBar(state.sessions.length, state.sessions.length);
    state.isRunning = false;
    renderWidget();

    const summary = t(
      'logCompleted',
      `🎉 اكتملت المعالجة الذكية السريعة!\n- تم حفظها وتطبيقها: ${successCount}\n- مضبوطة مسبقاً: ${skipCount}\n- الأخطاء: ${errorCount}`,
      [String(successCount), String(skipCount), String(errorCount)],
    );
    logMessage(summary);

    // إزالة اللون الأخضر عن جميع الحصص بعد الانتهاء التام
    await sleep(2000);
    clearAllHighlights();
    logMessage(t('logHighlightsCleared', '✨ تم إزالة تمييز الألوان عن الحصص.'));
  }

  function updateSessionStatus(sessionId, status, text) {
    const s = state.sessions.find((item) => item.id === sessionId);
    if (s) {
      s.status = status;
      s.statusText = text;
      renderLogTable();
    }
  }

  function logMessage(msg) {
    const teamsLang = detectTeamsLanguage();
    const timeLocale = teamsLang === 'ar' ? 'ar-SA' : teamsLang === 'en' ? 'en-US' : teamsLang;
    const time = new Date().toLocaleTimeString(timeLocale, {
      hour12: true,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    state.logs.unshift({ time, msg });
    if (state.logs.length > 80) state.logs.pop();
    renderLiveLog();
  }

  // --- Teams In-Page Language Detection ---
  function detectTeamsLanguage() {
    // 0. Check Teams config in head element (Teams injects localeCode e.g. "ar-sa", "en-us" here)
    try {
      const headConfig = document.head?.getAttribute('data-config');
      if (headConfig) {
        const decoded = decodeURIComponent(headConfig);
        const match = decoded.match(/"localeCode"\s*:\s*"([^"]+)"/i);
        if (match && match[1]) {
          const loc = match[1].toLowerCase().trim();
          if (loc.startsWith('ar')) return 'ar';
          if (loc.startsWith('en')) return 'en';
          if (loc.startsWith('fr')) return 'fr';
          if (loc.startsWith('es')) return 'es';
          if (loc.startsWith('de')) return 'de';
          if (loc.startsWith('tr')) return 'tr';
          if (loc.startsWith('ur')) return 'ur';
          if (loc.startsWith('hi')) return 'hi';
          if (loc.startsWith('pt')) return 'pt_BR';
          if (loc.startsWith('id')) return 'id';
          if (loc.startsWith('ru')) return 'ru';
          if (loc.startsWith('zh')) return 'zh_CN';
          if (loc.startsWith('ja')) return 'ja';
          if (loc.startsWith('it')) return 'it';
          if (loc.startsWith('nl')) return 'nl';
          if (loc.startsWith('pl')) return 'pl';
          if (loc.startsWith('ko')) return 'ko';
        }
      }
    } catch (e) {}

    // 1. Check HTML/Body lang attribute (Teams sets this to e.g. "en-us", "ar-sa", "en", "ar", etc.)
    const htmlLang = (
      document.documentElement.getAttribute('lang') ||
      document.body?.getAttribute('lang') ||
      ''
    )
      .toLowerCase()
      .trim();

    if (htmlLang) {
      if (htmlLang.startsWith('ar')) return 'ar';
      if (htmlLang.startsWith('en')) return 'en';
      if (htmlLang.startsWith('fr')) return 'fr';
      if (htmlLang.startsWith('es')) return 'es';
      if (htmlLang.startsWith('de')) return 'de';
      if (htmlLang.startsWith('tr')) return 'tr';
      if (htmlLang.startsWith('ur')) return 'ur';
      if (htmlLang.startsWith('hi')) return 'hi';
      if (htmlLang.startsWith('pt')) return 'pt_BR';
      if (htmlLang.startsWith('id')) return 'id';
      if (htmlLang.startsWith('ru')) return 'ru';
      if (htmlLang.startsWith('zh')) return 'zh_CN';
      if (htmlLang.startsWith('ja')) return 'ja';
      if (htmlLang.startsWith('it')) return 'it';
      if (htmlLang.startsWith('nl')) return 'nl';
      if (htmlLang.startsWith('pl')) return 'pl';
      if (htmlLang.startsWith('ko')) return 'ko';
    }

    // 2. Check document direction: RTL is Arabic/Urdu, LTR is English/European
    const docDir = (
      document.documentElement.getAttribute('dir') ||
      document.body?.getAttribute('dir') ||
      ''
    ).toLowerCase();

    // 3. Check Teams UI navigation & button keywords on the page
    const pageText = (document.body ? document.body.innerText || '' : '').slice(0, 5000);

    if (/Calendar|Meet now|Today|Filter applied|Work week|Activity|Chat/i.test(pageText)) {
      return 'en';
    }
    if (/التقويم|الاجتماع الآن|اليوم|تصفية|أسبوع|النشاط|الدردشة/i.test(pageText)) {
      return 'ar';
    }
    if (/Calendrier|Aujourd'hui|Semaine/i.test(pageText)) {
      return 'fr';
    }
    if (/Calendario|Reunirse ahora|Semana/i.test(pageText)) {
      return 'es';
    }
    if (/Kalender|Jetzt besprechen|Woche/i.test(pageText)) {
      return 'de';
    }
    if (/Takvim|Şimdi toplantı yap|Hafta/i.test(pageText)) {
      return 'tr';
    }

    // 4. Direction fallback
    if (docDir === 'rtl') return 'ar';
    if (docDir === 'ltr') return 'en';

    return 'en';
  }

  function getTeamsDir(lang) {
    if (lang === 'ar' || lang === 'ur') return 'rtl';
    const domDir = (
      document.documentElement.getAttribute('dir') ||
      document.body?.getAttribute('dir') ||
      ''
    ).toLowerCase();
    if (domDir === 'rtl' || domDir === 'ltr') return domDir;
    return 'ltr';
  }

  // --- Localization helper (Driven by Teams In-Page Language) ---
  function t(key, defaultVal, subs) {
    const lang = detectTeamsLanguage();
    let dict =
      (typeof self !== 'undefined' && self.TWC_I18N && self.TWC_I18N[lang]) ||
      (typeof window !== 'undefined' && window.TWC_I18N && window.TWC_I18N[lang]);

    if (!dict) {
      const fallbackLang = lang === 'ar' ? 'ar' : 'en';
      dict = (typeof self !== 'undefined' && self.TWC_I18N && self.TWC_I18N[fallbackLang]) || {};
    }

    let msg = dict ? dict[key] : null;

    if (!msg && typeof chrome !== 'undefined' && chrome.i18n?.getMessage) {
      try {
        const cMsg = chrome.i18n.getMessage(key);
        if (cMsg) msg = cMsg;
      } catch (e) {}
    }

    if (!msg) msg = defaultVal !== undefined ? defaultVal : key;

    if (subs && Array.isArray(subs)) {
      subs.forEach((val, idx) => {
        msg = msg.replace(new RegExp(`\\$${idx + 1}`, 'g'), val);
      });
      if (subs.length > 0) {
        msg = msg.replace(/\$COUNT\$|\$TOTAL\$/g, subs[0]);
      }
      if (subs.length > 1) {
        msg = msg.replace(/\$TOTAL\$/g, subs[1]);
      }
    } else if (subs !== undefined) {
      msg = msg.replace(/\$1|\$COUNT\$|\$TOTAL\$/g, subs);
    }

    return msg;
  }

  // --- Widget Rendering (Prevent Duplicate Widgets) ---
  let widgetContainer = null;

  function ensureWidget() {
    const sessions = findCalendarSessions();
    if (sessions.length === 0) {
      const existing = document.getElementById('twc-floating-widget');
      if (existing) existing.remove();
      return;
    }

    const teamsLang = detectTeamsLanguage();
    const teamsDir = getTeamsDir(teamsLang);

    if (!document.getElementById('twc-floating-widget')) {
      widgetContainer = document.createElement('div');
      widgetContainer.id = 'twc-floating-widget';
      widgetContainer.className = `twc-widget twc-${teamsDir}`;
      widgetContainer.dir = teamsDir;
      widgetContainer.setAttribute('data-teams-lang', teamsLang);
      document.body.appendChild(widgetContainer);
    } else {
      widgetContainer = document.getElementById('twc-floating-widget');
      widgetContainer.dir = teamsDir;
      widgetContainer.className =
        widgetContainer.className.replace(/\btwc-(rtl|ltr)\b/g, '') + ` twc-${teamsDir}`;
      widgetContainer.setAttribute('data-teams-lang', teamsLang);
    }

    renderWidget();
  }

  function renderWidget() {
    if (!widgetContainer) return;

    const teamsLang = detectTeamsLanguage();
    const teamsDir = getTeamsDir(teamsLang);
    widgetContainer.dir = teamsDir;
    widgetContainer.className =
      (state.widgetCollapsed ? 'twc-widget twc-collapsed ' : 'twc-widget twc-expanded ') + `twc-${teamsDir}`;
    widgetContainer.setAttribute('data-teams-lang', teamsLang);

    const sessionCount = state.sessions.length || findCalendarSessions().length;

    if (state.widgetCollapsed) {
      widgetContainer.className = 'twc-widget twc-collapsed';
      const pillTitle = t('widgetPillTitle', 'فتح لوحة تحكم حصص الأسبوع');
      const pillText = t('widgetPillText', `الضبط الذكي السريع (${sessionCount})`, [String(sessionCount)]);
      widgetContainer.innerHTML = `
        <div class="twc-pill" id="twc-expand-btn" title="${escapeHtml(pillTitle)}">
          <span class="twc-pill-icon">⚡</span>
          <span class="twc-pill-text">${escapeHtml(pillText)}</span>
        </div>
      `;
      document.getElementById('twc-expand-btn')?.addEventListener('click', () => {
        state.widgetCollapsed = false;
        renderWidget();
      });
      return;
    }

    const titleText = t('widgetTitle', 'الضبط الذكي السريع للحصص');
    const badgeText = t('detectedCount', `${sessionCount} حصة`, [String(sessionCount)]);
    const refreshTitle = t('refreshBtn', 'إعادة فحص التقويم');
    const collapseTitle = t('collapseTitle', 'تصغير النافذة');
    const sectionTitle = t('disableSettings', 'خيارات التعطيل للحصص:');
    const micText = t('mic', '🎤 كتم المايكروفون');
    const camText = t('cam', '📷 إيقاف الكاميرا');
    const chatText = t('chat', '💬 إيقاف الدردشة');
    const reactText = t('reactions', '👍 إيقاف التفاعلات');
    const speedModeText = t('speedMode', '⚡ وضع تكيفي فائق السرعة');
    const speedDescText = t('speedDesc', 'ينتقل فور انتهاء التحميل وظهور العناصر');
    const startText = t('startBtn', '🚀 ابدأ الضبط الذكي السريع للأسبوع');
    const pauseText = state.isPaused ? t('resumeBtn', '▶️ استئناف') : t('pauseBtn', '⏸️ إيقاف مؤقت');
    const stopText = t('stopBtn', '⏹️ إلغاء العملية');
    const readyText = t('statusReady', 'جاهز للبدء');
    const tabLogsText = t('tabLiveLog', 'السجل المباشر');
    const tabSessionsText = `${t('tabSessionsList', 'قائمة الحصص')} (${sessionCount})`;

    widgetContainer.className = 'twc-widget twc-expanded';
    widgetContainer.innerHTML = `
      <div class="twc-header">
        <div class="twc-title">
          <span class="twc-icon">⚡</span>
          <span>${escapeHtml(titleText)}</span>
          <span class="twc-count-badge">${escapeHtml(badgeText)}</span>
        </div>
        <div class="twc-header-actions">
          <button id="twc-refresh-btn" class="twc-btn-icon" title="${escapeHtml(refreshTitle)}">🔄</button>
          <button id="twc-collapse-btn" class="twc-btn-icon" title="${escapeHtml(collapseTitle)}">🗕</button>
        </div>
      </div>

      <div class="twc-body">
        <div class="twc-section-title">${escapeHtml(sectionTitle)}</div>
        <div class="twc-toggles-grid">
          <label class="twc-checkbox-label">
            <input type="checkbox" id="twc-set-mic" ${state.settings.disableMic ? 'checked' : ''} ${state.isRunning ? 'disabled' : ''}>
            <span>${escapeHtml(micText)}</span>
          </label>
          <label class="twc-checkbox-label">
            <input type="checkbox" id="twc-set-cam" ${state.settings.disableCamera ? 'checked' : ''} ${state.isRunning ? 'disabled' : ''}>
            <span>${escapeHtml(camText)}</span>
          </label>
          <label class="twc-checkbox-label">
            <input type="checkbox" id="twc-set-chat" ${state.settings.disableChat ? 'checked' : ''} ${state.isRunning ? 'disabled' : ''}>
            <span>${escapeHtml(chatText)}</span>
          </label>
          <label class="twc-checkbox-label">
            <input type="checkbox" id="twc-set-reactions" ${state.settings.disableReactions ? 'checked' : ''} ${state.isRunning ? 'disabled' : ''}>
            <span>${escapeHtml(reactText)}</span>
          </label>
        </div>

        <div class="twc-speed-badge-bar">
          <span class="twc-smart-tag">${escapeHtml(speedModeText)}</span>
          <span class="twc-smart-desc">${escapeHtml(speedDescText)}</span>
        </div>

        <div class="twc-actions-row">
          ${
            !state.isRunning
              ? `
            <button id="twc-start-btn" class="twc-btn twc-btn-primary">
              ${escapeHtml(startText)}
            </button>
          `
              : `
            <button id="twc-pause-btn" class="twc-btn twc-btn-warning">
              ${escapeHtml(pauseText)}
            </button>
            <button id="twc-stop-btn" class="twc-btn twc-btn-danger">
              ${escapeHtml(stopText)}
            </button>
          `
          }
        </div>

        <div class="twc-progress-box" style="${state.isRunning || state.sessions.length > 0 ? '' : 'display:none;'}">
          <div class="twc-progress-info">
            <span id="twc-progress-text">${escapeHtml(readyText)}</span>
            <span id="twc-progress-percent">0%</span>
          </div>
          <div class="twc-progress-track">
            <div id="twc-progress-fill" class="twc-progress-fill" style="width: 0%;"></div>
          </div>
        </div>

        <div class="twc-tabs-bar">
          <button id="twc-tab-logs" class="twc-tab-btn active">${escapeHtml(tabLogsText)}</button>
          <button id="twc-tab-sessions" class="twc-tab-btn">${escapeHtml(tabSessionsText)}</button>
        </div>

        <div id="twc-log-container" class="twc-log-box"></div>
        <div id="twc-sessions-container" class="twc-sessions-box" style="display: none;"></div>

        <div class="twc-footer">
          <a href="https://buymeacoffee.com/ksa402" target="_blank" rel="noopener noreferrer" class="twc-coffee-link" id="twc-coffee-btn">
            <span class="twc-coffee-icon">☕</span>
            <span>${escapeHtml(t('buyMeACoffee', 'ادعمني بقهوة ☕'))}</span>
          </a>
        </div>
      </div>
    `;

    bindWidgetEvents();
    renderLiveLog();
    renderLogTable();
  }

  function bindWidgetEvents() {
    document.getElementById('twc-collapse-btn')?.addEventListener('click', () => {
      state.widgetCollapsed = true;
      renderWidget();
    });

    document.getElementById('twc-refresh-btn')?.addEventListener('click', () => {
      clearAllHighlights();
      state.sessions = findCalendarSessions();
      logMessage(
        t('logRescanned', `🔄 تم فحص التقويم: تم العثور على ${state.sessions.length} حصة.`, [
          String(state.sessions.length),
        ]),
      );
      renderWidget();
    });

    document.getElementById('twc-set-mic')?.addEventListener('change', (e) => {
      state.settings.disableMic = e.target.checked;
    });

    document.getElementById('twc-set-cam')?.addEventListener('change', (e) => {
      state.settings.disableCamera = e.target.checked;
    });

    document.getElementById('twc-set-chat')?.addEventListener('change', (e) => {
      state.settings.disableChat = e.target.checked;
    });

    document.getElementById('twc-set-reactions')?.addEventListener('change', (e) => {
      state.settings.disableReactions = e.target.checked;
    });

    document.getElementById('twc-start-btn')?.addEventListener('click', runAllSessions);

    document.getElementById('twc-pause-btn')?.addEventListener('click', () => {
      state.isPaused = !state.isPaused;
      renderWidget();
    });

    document.getElementById('twc-stop-btn')?.addEventListener('click', () => {
      state.shouldStop = true;
      state.isRunning = false;
      clearAllHighlights();
      renderWidget();
      logMessage(t('logCancelled', '⏹️ تم إلغاء العملية بناءً على طلبك.'));
    });

    document.getElementById('twc-tab-logs')?.addEventListener('click', () => {
      document.getElementById('twc-tab-logs')?.classList.add('active');
      document.getElementById('twc-tab-sessions')?.classList.remove('active');
      const l = document.getElementById('twc-log-container');
      const s = document.getElementById('twc-sessions-container');
      if (l) l.style.display = 'block';
      if (s) s.style.display = 'none';
    });

    document.getElementById('twc-tab-sessions')?.addEventListener('click', () => {
      document.getElementById('twc-tab-sessions')?.classList.add('active');
      document.getElementById('twc-tab-logs')?.classList.remove('active');
      const l = document.getElementById('twc-log-container');
      const s = document.getElementById('twc-sessions-container');
      if (l) l.style.display = 'none';
      if (s) s.style.display = 'block';
    });

    document.getElementById('twc-coffee-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      window.open('https://buymeacoffee.com/ksa402', '_blank');
    });
  }

  function updateProgressBar(current, total) {
    const percent = total > 0 ? Math.round((current / total) * 100) : 0;
    const fill = document.getElementById('twc-progress-fill');
    const percentEl = document.getElementById('twc-progress-percent');
    const textEl = document.getElementById('twc-progress-text');

    if (fill) fill.style.width = `${percent}%`;
    if (percentEl) percentEl.textContent = `${percent}%`;
    if (textEl) {
      if (current >= total && total > 0) {
        textEl.textContent = t('completedCount', `تم الانتهاء (${total}/${total})`, [String(total)]);
      } else {
        textEl.textContent = t('processingSession', `جاري المعالجة: الحصة ${current + 1} من ${total}`, [
          String(current + 1),
          String(total),
        ]);
      }
    }
  }

  function renderLiveLog() {
    const container = document.getElementById('twc-log-container');
    if (!container) return;
    container.innerHTML = state.logs
      .map(
        (item) => `
      <div class="twc-log-item">
        <span class="twc-log-time">${item.time}</span>
        <span class="twc-log-msg">${escapeHtml(item.msg)}</span>
      </div>
    `,
      )
      .join('');
  }

  function renderLogTable() {
    const container = document.getElementById('twc-sessions-container');
    if (!container) return;

    if (state.sessions.length === 0) {
      container.innerHTML = `<div class="twc-empty-hint">${escapeHtml(t('emptySessionsHint', 'اضغط "إعادة فحص" لقراءة الحصص من التقويم'))}</div>`;
      return;
    }

    container.innerHTML = state.sessions
      .map((s, idx) => {
        let badgeClass = 'badge-pending';
        let statusText = s.statusText || t('statusPending', 'في الانتظار');
        if (s.status === 'processing') badgeClass = 'badge-processing';
        if (s.status === 'done') {
          badgeClass = 'badge-done';
          statusText = t('statusDone', 'تم الحفظ والتطبيق ✓');
        }
        if (s.status === 'skipped') {
          badgeClass = 'badge-skipped';
          statusText = t('statusSkipped', 'مضبوطة مسبقاً');
        }
        if (s.status === 'error') {
          badgeClass = 'badge-error';
          statusText = `${t('statusFailed', 'فشل')}: ${s.statusText || ''}`;
        }

        return `
        <div class="twc-session-row">
          <span class="twc-session-num">${idx + 1}</span>
          <div class="twc-session-details">
            <div class="twc-session-name">${escapeHtml(s.title)}</div>
            <div class="twc-session-time">${escapeHtml(s.time)}</div>
          </div>
          <span class="twc-badge ${badgeClass}">${escapeHtml(statusText)}</span>
        </div>
      `;
      })
      .join('');
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // --- Runtime Messages ---
  chrome.runtime?.onMessage?.addListener((request, sender, sendResponse) => {
    const sessions = findCalendarSessions();

    if (request.action === 'GET_STATUS') {
      const teamsLang = detectTeamsLanguage();
      const teamsDir = getTeamsDir(teamsLang);
      sendResponse({
        isRunning: state.isRunning,
        isPaused: state.isPaused,
        sessionCount: sessions.length,
        settings: state.settings,
        logs: state.logs.slice(0, 10),
        hasCal: sessions.length > 0,
        teamsLanguage: teamsLang,
        teamsDir: teamsDir,
      });
      return true;
    } else if (request.action === 'START_AUTOMATION') {
      if (request.settings) {
        Object.assign(state.settings, request.settings);
      }
      if (sessions.length > 0) {
        runAllSessions();
        sendResponse({ success: true });
      }
      return true;
    } else if (request.action === 'STOP_AUTOMATION') {
      state.shouldStop = true;
      state.isRunning = false;
      renderWidget();
      sendResponse({ success: true });
      return true;
    }
  });

  // --- Dynamic Scanner ---
  let lastFoundCount = 0;
  function scanAndInit() {
    const sessions = findCalendarSessions();
    if (sessions.length > 0) {
      if (sessions.length !== lastFoundCount) {
        lastFoundCount = sessions.length;
        state.sessions = sessions;
        ensureWidget();
        logMessage(
          t('logDetected', `✓ تم اكتشاف ${sessions.length} حصة في التقويم.`, [String(sessions.length)]),
        );
      }
    } else {
      const existing = document.getElementById('twc-floating-widget');
      if (existing) existing.remove();
      // Forget the count so the widget is recreated when the same number of sessions appears again
      lastFoundCount = 0;
    }
  }

  const observer = new MutationObserver(() => {
    if (!state.isRunning) {
      scanAndInit();
    }
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      observer.observe(document.body, { childList: true, subtree: true });
    });
  }

  setInterval(scanAndInit, 2000);
  setTimeout(scanAndInit, 1500);
})();
