// 应用内输入对话框
// Electron 不支持 window.prompt（点了没反应、只报一句 not supported），
// 剪辑台里所有「要用户输一段字」的地方都走这里：
//   const v = await askText('音乐路径', 'D:\\bgm.mp3');
//   const form = await askForm({ title, fields: [...] });   // 一次问多个
(function () {
  let dialog = null;

  function ensure() {
    if (dialog && document.body.contains(dialog)) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'askDialog';
    dialog.className = 'hs-dialog ask-dialog';
    dialog.innerHTML = `
      <h2 id="askTitle">输入</h2>
      <p class="hint" id="askMessage"></p>
      <div class="ask-fields" id="askFields"></div>
      <div class="hs-dialog-foot">
        <button class="ghost" type="button" id="askCancel">取消</button>
        <button class="hs-primary" type="button" id="askOk">确定</button>
      </div>`;
    document.body.append(dialog);
    return dialog;
  }

  function buildField(f) {
    const label = document.createElement('label');
    label.className = 'ask-field' + (f.type === 'checkbox' ? ' ask-check' : '');
    if (f.label) {
      const span = document.createElement('span');
      span.textContent = f.label;
      label.append(span);
    }
    let input;
    if (f.type === 'select') {
      input = document.createElement('select');
      for (const opt of f.options ?? []) {
        const o = document.createElement('option');
        o.value = typeof opt === 'string' ? opt : String(opt.value ?? opt);
        o.textContent = typeof opt === 'string' ? opt : String(opt.label ?? opt.value ?? opt);
        input.append(o);
      }
      input.value = f.value ?? '';
    } else if (f.type === 'textarea') {
      input = document.createElement('textarea');
      input.rows = f.rows ?? 3;
      input.value = f.value ?? '';
      if (f.placeholder) input.placeholder = f.placeholder;
      if (f.readonly) input.readOnly = true;
    } else if (f.type === 'checkbox') {
      input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(f.value);
    } else {
      input = document.createElement('input');
      input.type = f.type ?? 'text';
      input.value = f.value ?? '';
      if (f.placeholder) input.placeholder = f.placeholder;
      if (f.readonly) input.readOnly = true;
    }
    input.dataset.name = f.name;
    label.append(input);
    return label;
  }

  /**
   * 弹一个表单，返回 { 字段名: 值 }；取消返回 null
   * fields: [{ name, label, type, value, placeholder, options, rows, readonly }]
   */
  function askForm(opts = {}) {
    const { title = '输入', message = '', okText = '确定', cancelText = '取消', fields = [] } = opts;
    return new Promise((resolve) => {
      const d = ensure();
      d.querySelector('#askTitle').textContent = title;
      const msg = d.querySelector('#askMessage');
      msg.textContent = message;
      msg.hidden = !message;
      d.querySelector('#askOk').textContent = okText;
      d.querySelector('#askCancel').textContent = cancelText;

      const box = d.querySelector('#askFields');
      box.innerHTML = '';
      const inputs = [];
      for (const f of fields) {
        const label = buildField(f);
        box.append(label);
        inputs.push(label.querySelector('input, textarea, select'));
      }

      const collect = () => {
        const out = {};
        for (const input of inputs) {
          out[input.dataset.name] = input.type === 'checkbox' ? input.checked : input.value;
        }
        return out;
      };

      const cleanup = () => {
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        d.removeEventListener('cancel', onEsc);
        d.removeEventListener('keydown', onKey);
      };
      const onOk = () => { cleanup(); d.close(); resolve(collect()); };
      const onCancel = () => { cleanup(); d.close(); resolve(null); };
      const onEsc = (e) => { e.preventDefault(); onCancel(); };
      const onKey = (e) => {
        if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); onOk(); }
      };
      const okBtn = d.querySelector('#askOk');
      const cancelBtn = d.querySelector('#askCancel');
      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      d.addEventListener('cancel', onEsc);
      d.addEventListener('keydown', onKey);

      d.showModal();
      const first = inputs[0];
      if (first) {
        first.focus();
        if (first.select) first.select();
      }
    });
  }

  /** 单行/多行文本；取消返回 null */
  async function askText(message, defaultValue = '', opts = {}) {
    const r = await askForm({
      title: opts.title ?? '输入',
      message,
      okText: opts.okText ?? '确定',
      fields: [{
        name: 'value',
        label: '',
        type: opts.multiline ? 'textarea' : 'text',
        value: defaultValue,
        rows: opts.rows ?? 3,
        placeholder: opts.placeholder ?? '',
      }],
    });
    return r ? r.value : null;
  }

  /** 自动配乐这类「选完就不用再问」的小确认 */
  async function askConfirm(message, opts = {}) {
    const r = await askForm({
      title: opts.title ?? '确认',
      message,
      okText: opts.okText ?? '确定',
      cancelText: opts.cancelText ?? '取消',
      fields: [],
    });
    return Boolean(r);
  }

  window.askForm = askForm;
  window.askText = askText;
  window.askConfirm = askConfirm;
})();
