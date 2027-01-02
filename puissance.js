// Sélection directe de la puissance pour la ligne désignée au début de l’appui.
(function installPowerPicker() {
  let gesture = null, menu = null, suppressClick = false;
  const setting = byRadio('Power');
  function capture(lineTag) {
    const s = A.snap;
    if (!s || A.ptt || A.op || A.dialog || A.locked || A.waiting || A.pickLine !== null) return null;
    const line = lineTag === 'active' ? s.sel : Number(lineTag), l = s.lines[line];
    if (!l || s.fn === 1 || s.fn === 5 || s.spectrum) return null;
    return { gen: A.gen, page: A.page, view: uiMode(), line, selected: s.sel, bank: s.bank, kind: l.kind, number: l.number, hz: l.hz };
  }
  function matches(ctx, s, selected) {
    const l = s?.lines[ctx.line];
    return !!l && A.gen === ctx.gen && A.page === ctx.page && uiMode() === ctx.view && s.sel === selected &&
      s.bank === ctx.bank && l.kind === ctx.kind && l.number === ctx.number && l.hz === ctx.hz &&
      s.fn !== 1 && s.fn !== 5 && !s.spectrum && !A.ptt;
  }
  function stopGesture() {
    if (gesture) clearTimeout(gesture.timer);
    gesture = null;
  }
  function dismiss() {
    if (menu && menu.html === A.dialog) { A.dialog = null; render(); }
    menu = null;
  }
  function openMenu(button, ctx) {
    if (!ctx || !button.isConnected || A.dialog || !matches(ctx, A.snap, ctx.selected)) return false;
    const options = kindOf(setting, A.model).c.slice().reverse(), power = A.snap.lines[ctx.line].power;
    const app = $('app').getBoundingClientRect(), anchor = button.getBoundingClientRect();
    const width = Math.min(196, app.width - 12);
    const left = Math.max(6, Math.min(anchor.left - app.left, app.width - width - 6));
    const height = Math.min(app.height - 12, 38 + 32 * options.length);
    const below = anchor.bottom - app.top + 4, above = anchor.top - app.top - 4 - height;
    const top = below + height <= app.height - 6 ? below : above >= 6 ? above : Math.max(6, app.height - height - 6);
    const rows = options.map(([value, name]) => `<button type="button" class="power-option" data-a="powerpick:${value}" data-power-option="${value}" aria-pressed="${power === value}"><span>${esc(name)}</span>${value === power ? icon('check') : ''}</button>`).join('');
    const title = `Puissance · Ligne ${LAB[ctx.line]}`;
    const html = `<div class="dlg power-menu" role="dialog" aria-modal="true" aria-label="${title}" style="width:${width}px;left:${left}px;top:${top}px"><div class="power-heading"><b>${title}</b><button type="button" data-a="powerclose" aria-label="Fermer">×</button></div>${rows}</div>`;
    menu = { ctx, html }; held = false; A.dialog = html; render();
    $('over').querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
    return true;
  }
  ACT.powerclose = dismiss;
  ACT.powerpick = async v => {
    if (!menu || menu.html !== A.dialog) return;
    const ctx = menu.ctx, value = Number(v);
    dismiss();
    if (!kindOf(setting, A.model).c.some(([n]) => n === value)) return;
    return applyPower(ctx, value);
  };
  ACT.nextpower = () => {
    const ctx = capture('active');
    if (!ctx) return say('La puissance ne peut pas être changée maintenant.');
    return applyPower(ctx, null);
  };
  function applyPower(ctx, value) {
    const changed = 'La ligne, le canal ou l’état du poste a changé. Rouvrez Puissance.';
    return op(async () => {
      let s = await freshStatus();
      if (!matches(ctx, s, ctx.selected)) return say(changed);
      const current = s.lines[ctx.line].power;
      if (value === null) value = current >= 7 ? 1 : current + 1;
      if (current === value) return;
      if (s.sel !== ctx.line) {
        const why = refusal(await ask(Proto.select(ctx.line)));
        s = await freshStatus();
        if (why || !matches(ctx, s, ctx.line)) { A.unsure = true; return say('Ligne non confirmée. ' + changed); }
      }
      const why = await write(setting, value, targetOf(s));
      s = await freshStatus();
      if (!matches(ctx, s, ctx.line)) { A.unsure = true; return say('Puissance non confirmée. ' + changed); }
      if (why || s.lines[ctx.line].power !== value) return say('Puissance non confirmée. ' + (why || 'Vérifiez la valeur sur le poste.'));
      say(`Ligne ${LAB[ctx.line]} · ${labelOf(setting, value, A.model)}`);
    });
  }
  addEventListener('pointerdown', e => {
    if (e.isPrimary === false || e.button !== 0) return;
    suppressClick = false;
    const b = e.target.closest?.('[data-power-line]');
    if (!b) return;
    stopGesture();
    const ctx = capture(b.dataset.powerLine);
    if (!ctx) return;
    const g = gesture = { id:e.pointerId, x:e.clientX, y:e.clientY, open:false, moved:false };
    g.timer = setTimeout(() => { if (gesture === g) g.open = openMenu(b, ctx); }, 480);
  }, true);
  function pointed(x, y) { return document.elementFromPoint(x, y)?.closest('[data-power-option]'); }
  addEventListener('pointermove', e => {
    if (!gesture || e.pointerId !== gesture.id) return;
    if (Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 8) gesture.moved = true;
    if (!gesture.open) { if (gesture.moved) { stopGesture(); suppressClick = true; } return; }
    const option = pointed(e.clientX, e.clientY);
    document.querySelectorAll('.power-option.pointed').forEach(b => b.classList.remove('pointed'));
    option?.classList.add('pointed');
  }, true);
  addEventListener('pointerup', e => {
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture;
    stopGesture();
    if (!g.open) return;
    suppressClick = true;
    if (g.moved || Math.hypot(e.clientX - g.x, e.clientY - g.y) > 8) {
      const option = pointed(e.clientX, e.clientY);
      if (option) ACT.powerpick(option.dataset.powerOption);
      else dismiss();
    }
  }, true);
  addEventListener('click', e => {
    if (suppressClick && e.detail !== 0) { suppressClick = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (menu && menu.html === A.dialog && e.target === $('over')) dismiss();
  }, true);
  addEventListener('contextmenu', e => { if (e.target.closest?.('[data-power-line]')) e.preventDefault(); });
  addEventListener('keydown', e => {
    const b = e.target.closest?.('[data-power-line]');
    if (b && (e.key === 'ArrowDown' || e.shiftKey && e.key === 'F10')) {
      e.preventDefault(); openMenu(b, capture(b.dataset.powerLine)); return;
    }
    if (!menu || menu.html !== A.dialog || !['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
    const rows = [...$('over').querySelectorAll('[data-power-option]')], i = rows.indexOf(e.target);
    if (rows.length) {
      e.preventDefault();
      rows[e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].focus();
    }
  }, true);
  function cancel() {
    if (gesture) suppressClick = true;
    stopGesture(); dismiss();
  }
  addEventListener('pointercancel', e => { if (gesture && gesture.id === e.pointerId) cancel(); }, true);
  addEventListener('blur', cancel);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  ONGEN.push(cancel);
})();

