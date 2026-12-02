window.__ModuleLoader__.load({
  id: '@local/dsh-session-params',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const dictionaries = {
      en: {
        title: 'Session parameters', intro: 'Saved in this profile\u2019s plugin configuration, so every new session can read them.',
        greeting: 'Greeting', favoriteColor: 'Favourite colour', note: 'Note', enabled: 'Use these values in new sessions',
        save: 'Save', saving: 'Saving\u2026', saved: 'Saved', loading: 'Loading\u2026', reload: 'Reload',
        noteHint: 'Optional. Shown to the model as extra context.', enabledHint: 'When off, new sessions receive nothing from this plugin.',
        loadFailed: 'Could not load the values', saveFailed: 'Could not save', notEditable: 'This profile cannot save plugin configuration.',
        restartHint: 'Per-session context is rebuilt from the saved configuration, so a new session sees the new values.',
      },
      zh: {
        title: '跨会话参数', intro: '保存在本 profile 的插件配置中，新会话都能读到这些值。',
        greeting: '问候语', favoriteColor: '喜欢的颜色', note: '备注', enabled: '在新会话中使用这些值',
        save: '保存', saving: '正在保存…', saved: '已保存', loading: '正在加载…', reload: '重新加载',
        noteHint: '可选，会作为额外上下文提供给模型。', enabledHint: '关闭后，新会话不再收到本插件的任何内容。',
        loadFailed: '读取失败', saveFailed: '保存失败', notEditable: '当前 profile 不支持保存插件配置。',
        restartHint: '保存后按新配置生成本会话上下文；新会话会读到新值。',
      },
    };
    const css = `
.sp-params{display:flex;flex-direction:column;gap:16px;max-width:560px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.sp-intro{margin:0;color:var(--dsw-alias-label-secondary)}
.sp-field{display:flex;flex-direction:column;gap:6px}
.sp-label{font-weight:600}
.sp-input,.sp-textarea{font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:7px 10px;width:100%;box-sizing:border-box}
.sp-textarea{min-height:72px;resize:vertical}
.sp-input:focus-visible,.sp-textarea:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.sp-hint{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px}
.sp-check{display:flex;align-items:center;gap:8px}
.sp-actions{display:flex;align-items:center;gap:10px}
.sp-button{font:inherit;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:6px 12px;cursor:pointer}
.sp-button:disabled{opacity:.55;cursor:default}
.sp-status{margin:0}
.sp-error{color:var(--dsw-alias-state-error-primary);white-space:pre-wrap}
.sp-muted{color:var(--dsw-alias-label-secondary)}
`;
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('session-params', dictionaries), 'session-params: dictionaries');
        const translate = ctx.locale.bind('session-params');
        const t = (key) => translate(key);

        function Panel() {
          const [state, setState] = React.useState(null);
          const [draft, setDraft] = React.useState(null);
          const [phase, setPhase] = React.useState('loading');
          const [error, setError] = React.useState('');

          const load = React.useCallback(async () => {
            setPhase('loading');
            setError('');
            try {
              const response = await fetch('/plugin/session-params/state', { credentials: 'same-origin', cache: 'no-store' });
              const data = await response.json();
              if (!response.ok || data?.ok !== true) throw new Error(data?.error || t('loadFailed'));
              setState(data.state);
              setDraft({
                greeting: data.state.greeting,
                favoriteColor: data.state.favoriteColor,
                note: data.state.note,
                enabled: data.state.enabled,
              });
              setPhase('ready');
            } catch (failure) {
              setError(String(failure?.message || failure));
              setPhase('failed');
            }
          }, []);

          React.useEffect(() => { load(); }, [load]);

          const save = async (event) => {
            event.preventDefault();
            if (!state || !draft) return;
            setPhase('saving');
            setError('');
            try {
              const response = await fetch('/plugin/session-params/save', {
                method: 'POST',
                credentials: 'same-origin',
                cache: 'no-store',
                headers: { 'content-type': 'application/json', 'x-session-params-token': state.token },
                body: JSON.stringify(draft),
              });
              const data = await response.json();
              if (!response.ok || data?.ok !== true) throw new Error(data?.error || t('saveFailed'));
              setState(data.state);
              setPhase('saved');
            } catch (failure) {
              setError(String(failure?.message || failure));
              setPhase('failed');
            }
          };

          const field = (key, label, hint, multiline) => h('div', { className: 'sp-field' },
            h('label', { className: 'sp-label', htmlFor: `sp-${key}` }, label),
            multiline
              ? h('textarea', {
                id: `sp-${key}`, className: 'sp-textarea', value: draft?.[key] ?? '',
                disabled: phase === 'saving', onChange: (event) => setDraft({ ...draft, [key]: event.target.value }),
              })
              : h('input', {
                id: `sp-${key}`, className: 'sp-input', type: 'text', value: draft?.[key] ?? '',
                disabled: phase === 'saving', onChange: (event) => setDraft({ ...draft, [key]: event.target.value }),
              }),
            hint ? h('p', { className: 'sp-hint' }, hint) : null);

          return h('section', { className: 'sp-params' },
            h('style', null, css),
            h('h3', { className: 'sp-muted', style: { margin: 0, fontSize: '13px', fontWeight: 600 } }, t('title')),
            h('p', { className: 'sp-intro' }, t('intro')),
            phase === 'loading' && h('p', { className: 'sp-status sp-muted' }, t('loading')),
            error ? h('p', { className: 'sp-status sp-error', role: 'alert' }, error) : null,
            state && !state.editable ? h('p', { className: 'sp-status sp-error', role: 'alert' }, t('notEditable')) : null,
            state && draft ? h('form', { onSubmit: save },
              field('greeting', t('greeting')),
              field('favoriteColor', t('favoriteColor')),
              field('note', t('note'), t('noteHint'), true),
              h('div', { className: 'sp-field' },
                h('label', { className: 'sp-check' },
                  h('input', {
                    type: 'checkbox', checked: draft.enabled,
                    disabled: phase === 'saving' || !state.editable,
                    onChange: (event) => setDraft({ ...draft, enabled: event.target.checked }),
                  }),
                  h('span', { className: 'sp-label' }, t('enabled'))),
                h('p', { className: 'sp-hint' }, t('enabledHint'))),
              h('div', { className: 'sp-actions' },
                h('button', { type: 'submit', className: 'sp-button', disabled: phase === 'saving' || !state.editable }, phase === 'saving' ? t('saving') : t('save')),
                h('button', { type: 'button', className: 'sp-button', disabled: phase === 'saving', onClick: load }, t('reload')),
                phase === 'saved' ? h('span', { className: 'sp-muted', role: 'status' }, t('saved')) : null),
              h('p', { className: 'sp-hint' }, t('restartHint')))
              : null);
        }

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'session-params', order: 16, label: () => t('title'),
        }, Panel));
      },
    };
  },
});
