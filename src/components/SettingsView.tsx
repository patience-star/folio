import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ClipboardCopy,
  Cloud,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Sun,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type {
  AIProvider,
  AISettings,
  AITemplate,
  OutputFormat,
  SyncProvider,
  SyncSettings,
  ThemeMode,
  TypographySettings,
} from '../types';
import {
  exportFullBackupJson,
  importFullBackupJson,
  uid,
} from '../lib/db';
import { FREE_API_PRESETS, type FreeAPIPreset } from '../lib/ai';
import { FONT_PRESETS, FONT_SCALES, THEME_MODES } from '../lib/typography';

interface SettingsViewProps {
  settings: AISettings;
  typography: TypographySettings;
  syncSettings: SyncSettings;
  syncing: boolean;
  templates: AITemplate[];
  onSaveSettings: (next: AISettings) => void;
  onChangeTypography: (next: TypographySettings) => void;
  onSaveSyncSettings: (next: SyncSettings) => void;
  onTriggerSync: (overrideSettings?: SyncSettings) => Promise<void>;
  onAddTemplate: (tpl: AITemplate) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onImportSample: () => Promise<void>;
  onDataChanged: (toastMessage: string) => Promise<void>;
}

export function SettingsView({
  settings,
  typography,
  syncSettings,
  syncing,
  templates,
  onSaveSettings,
  onChangeTypography,
  onSaveSyncSettings,
  onTriggerSync,
  onAddTemplate,
  onDeleteTemplate,
  onImportSample,
  onDataChanged,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AISettings>(settings);
  const [syncDraft, setSyncDraft] = useState<SyncSettings>(syncSettings);
  const [showNewTemplate, setShowNewTemplate] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplFormat, setTplFormat] = useState<OutputFormat>('markdown');
  const [tplPrompt, setTplPrompt] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedShortcut, setCopiedShortcut] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);

  const shortcutUrlTemplate =
    'https://patience-star.github.io/folio/?capture=1&title=[标题]&url=[链接]&text=[文本]';

  const updateProvider = (provider: AIProvider) => {
    const next = { ...draft, provider };
    setDraft(next);
    onSaveSettings(next);
  };

  const applyFreePreset = (preset: FreeAPIPreset) => {
    const next: AISettings =
      preset.provider === 'gemini'
        ? {
            ...draft,
            provider: 'gemini',
            geminiModel: preset.model,
          }
        : {
            ...draft,
            provider: 'openai',
            openaiBaseUrl: preset.baseUrl || draft.openaiBaseUrl,
            openaiModel: preset.model,
          };
    setDraft(next);
    onSaveSettings(next);
    setStatusMsg({
      type: 'success',
      text: `已一键填入「${preset.name}」免费配置！填入你的免费密钥并保存即可直连。`,
    });
  };

  const handleCopyShortcutUrl = async () => {
    try {
      await navigator.clipboard.writeText(shortcutUrlTemplate);
      setCopiedShortcut(true);
      window.setTimeout(() => setCopiedShortcut(false), 2200);
    } catch {
      setStatusMsg({ type: 'error', text: '请手动复制下方快捷指令 URL 模板。' });
    }
  };

  const updateSyncProvider = (provider: SyncProvider) => {
    const next = { ...syncDraft, provider };
    setSyncDraft(next);
    onSaveSyncSettings(next);
  };

  const handleSaveAi = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(draft);
    setStatusMsg({ type: 'success', text: 'AI 配置已保存在当前设备本地浏览器中。' });
  };

  const handleSaveAndSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    onSaveSyncSettings(syncDraft);
    if (syncDraft.provider === 'none') {
      setStatusMsg({ type: 'success', text: '已关闭云同步，数据仅保存在本机浏览器。' });
      return;
    }
    try {
      await onTriggerSync(syncDraft);
      setStatusMsg({ type: 'success', text: '多端云同步完成！另一台设备填入相同凭证即可无缝同步。' });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : '同步失败，请检查配置。',
      });
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !tplPrompt.trim()) return;
    const newTpl: AITemplate = {
      id: uid('tpl'),
      name: tplName.trim(),
      shortName: tplName.trim().slice(0, 6),
      description: tplDesc.trim() || '自定义 AI 整理模板',
      format: tplFormat,
      prompt: tplPrompt.trim(),
      isBuiltIn: false,
      createdAt: Date.now(),
    };
    await onAddTemplate(newTpl);
    setTplName('');
    setTplDesc('');
    setTplPrompt('');
    setShowNewTemplate(false);
  };

  const handleExportJson = async () => {
    const json = await exportFullBackupJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `folio-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg({ type: 'success', text: '已导出完整 JSON 备份文件。' });
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const summary = await importFullBackupJson(text);
      await onDataChanged(`已恢复 ${summary.items} 条资料、${summary.flashcards} 张闪卡`);
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : '导入失败，请确认是 Folio 导出的 JSON 文件',
      });
    } finally {
      e.target.value = '';
    }
  };

  const themeIcon = (id: ThemeMode) => {
    if (id === 'light') return <Sun size={14} />;
    if (id === 'dark') return <Moon size={14} />;
    return <Monitor size={14} />;
  };

  const lastSyncLabel = syncSettings.lastSyncedAt
    ? new Date(syncSettings.lastSyncedAt).toLocaleString('zh-CN', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '尚未同步';

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div>
          <h1 className="editorial-page-title">设置与同步中心</h1>
          <p className="settings-desc" style={{ marginTop: 3 }}>
            本地优先 · 支持手机与平板双向云同步、曜石深色模式与 BYOK 私有密钥。
          </p>
        </div>

        {statusMsg && (
          <div className={`notice-banner ${statusMsg.type}`}>{statusMsg.text}</div>
        )}

        {/* v1.5 Multi-Device Cloud Sync */}
        <form className="settings-card" onSubmit={handleSaveAndSync}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <h2 className="settings-card-title">
              <Cloud size={16} />
              <span>手机 ↔ 平板多端云同步</span>
            </h2>
            {syncSettings.provider !== 'none' && (
              <span className="mode-chip is-live">上次同步：{lastSyncLabel}</span>
            )}
          </div>

          <p className="settings-desc">
            采用<strong>双向时间戳 + 软删除合并</strong>，在手机拍资料、平板刷闪卡互不覆盖；无需自建服务器，数据仅保存在你自己的私有空间。
          </p>

          <div className="segmented" role="tablist" aria-label="云同步方式">
            {(
              [
                ['none', '仅本机'],
                ['github-gist', 'GitHub 私有 Gist'],
                ['webdav', 'WebDAV 网盘'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={syncDraft.provider === key}
                className={`segmented-btn ${syncDraft.provider === key ? 'active' : ''}`}
                onClick={() => updateSyncProvider(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {syncDraft.provider === 'github-gist' && (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="sync-gh-token">
                  GitHub Token（仅需勾选 gist 权限）
                </label>
                <input
                  id="sync-gh-token"
                  type="password"
                  className="text-input"
                  placeholder="ghp_... 或 github_pat_..."
                  value={syncDraft.githubToken}
                  onChange={(e) => setSyncDraft({ ...syncDraft, githubToken: e.target.value })}
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="sync-gh-gist">
                  私有 Gist ID（留空会自动创建或识别手机/平板已有同步库）
                </label>
                <input
                  id="sync-gh-gist"
                  type="text"
                  className="text-input"
                  placeholder="首次同步后自动填充"
                  value={syncDraft.githubGistId || syncSettings.githubGistId}
                  onChange={(e) => setSyncDraft({ ...syncDraft, githubGistId: e.target.value })}
                />
              </div>

              <details className="sync-guide">
                <summary>1 分钟获取 GitHub 私有 Gist Token（保姆级步骤）</summary>
                <ol>
                  <li>
                    打开 GitHub → Settings → Developer settings → Personal access tokens →{' '}
                    <strong>Tokens (classic)</strong> → Generate new token。
                  </li>
                  <li>
                    备注写 <code>Folio Sync</code>，权限里<strong>只勾选 <code>gist</code></strong> 一项即可，点击生成。
                  </li>
                  <li>
                    把同一个 Token 分别粘贴到你的手机和平板里，点「保存并立即同步」，Folio 会自动创建并共享同一个加密隐藏（Secret）Gist。
                  </li>
                </ol>
              </details>

              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={syncDraft.autoSync}
                  onChange={(e) => {
                    const next = { ...syncDraft, autoSync: e.target.checked };
                    setSyncDraft(next);
                    onSaveSyncSettings(next);
                  }}
                />
                <span>打开应用及修改资料后自动后台同步</span>
              </label>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="submit" className="primary-btn" disabled={syncing}>
                  {syncing ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                  <span>{syncing ? '正在双向同步…' : '保存并立即同步'}</span>
                </button>
              </div>
            </>
          )}

          {syncDraft.provider === 'webdav' && (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="sync-dav-url">
                  WebDAV 目录地址（需支持浏览器 CORS，如自建 Nextcloud / Alist）
                </label>
                <input
                  id="sync-dav-url"
                  type="url"
                  className="text-input"
                  placeholder="https://dav.example.com/dav/folio/"
                  value={syncDraft.webdavUrl}
                  onChange={(e) => setSyncDraft({ ...syncDraft, webdavUrl: e.target.value })}
                />
              </div>
              <div className="two-col-fields">
                <div className="field-group">
                  <label className="field-label" htmlFor="sync-dav-user">
                    用户名
                  </label>
                  <input
                    id="sync-dav-user"
                    type="text"
                    className="text-input"
                    value={syncDraft.webdavUsername}
                    onChange={(e) => setSyncDraft({ ...syncDraft, webdavUsername: e.target.value })}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="sync-dav-pass">
                    应用密码
                  </label>
                  <input
                    id="sync-dav-pass"
                    type="password"
                    className="text-input"
                    value={syncDraft.webdavPassword}
                    onChange={(e) => setSyncDraft({ ...syncDraft, webdavPassword: e.target.value })}
                  />
                </div>
              </div>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={syncDraft.autoSync}
                  onChange={(e) => {
                    const next = { ...syncDraft, autoSync: e.target.checked };
                    setSyncDraft(next);
                    onSaveSyncSettings(next);
                  }}
                />
                <span>打开应用及修改资料后自动后台同步</span>
              </label>
              <div>
                <button type="submit" className="primary-btn" disabled={syncing}>
                  {syncing ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                  <span>{syncing ? '正在双向同步…' : '保存并立即同步'}</span>
                </button>
              </div>
            </>
          )}
        </form>

        {/* Appearance: Dark Mode + Typography */}
        <section className="settings-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <h2 className="settings-card-title">
              <Type size={16} />
              <span>深色模式与书刊字体</span>
            </h2>
            <div className="scale-pills" role="group" aria-label="正文字号">
              {FONT_SCALES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`scale-pill ${typography.fontScale === s.id ? 'active' : ''}`}
                  onClick={() => onChangeTypography({ ...typography, fontScale: s.id })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="theme-segmented" role="radiogroup" aria-label="外观模式">
            {THEME_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={typography.themeMode === m.id}
                className={`theme-seg-btn ${typography.themeMode === m.id ? 'active' : ''}`}
                onClick={() => onChangeTypography({ ...typography, themeMode: m.id })}
              >
                {themeIcon(m.id)}
                <span>{m.label}</span>
              </button>
            ))}
          </div>

          <div className="settings-font-grid">
            {FONT_PRESETS.map((preset) => {
              const active = typography.fontPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`font-preset-card ${active ? 'active' : ''}`}
                  onClick={() => onChangeTypography({ ...typography, fontPreset: preset.id })}
                >
                  <div className="font-preset-top">
                    <span
                      className="font-preset-sample"
                      style={{ fontFamily: preset.displayFont, fontWeight: preset.displayWeight }}
                    >
                      {preset.sampleTitle}
                    </span>
                    {active && <Check size={14} strokeWidth={2.5} />}
                  </div>
                  <div className="font-preset-meta">
                    <strong>{preset.name}</strong> · {preset.tagline}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Slim & Calm AI Configuration */}
        <form className="settings-card" onSubmit={handleSaveAi}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <h2 className="settings-card-title">
              <KeyRound size={16} />
              <span>AI 整理方式</span>
            </h2>
            <span className="mode-chip">
              {draft.provider === 'bridge'
                ? '0 元免配置'
                : draft.provider === 'demo'
                  ? '离线模式'
                  : '直连 API'}
            </span>
          </div>

          <div className="segmented" role="tablist" aria-label="AI 整理方式">
            <button
              type="button"
              role="tab"
              aria-selected={draft.provider === 'bridge'}
              className={`segmented-btn ${draft.provider === 'bridge' ? 'active' : ''}`}
              onClick={() => updateProvider('bridge')}
            >
              免费网页桥接
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={draft.provider === 'openai' || draft.provider === 'gemini'}
              className={`segmented-btn ${draft.provider === 'openai' || draft.provider === 'gemini' ? 'active' : ''}`}
              onClick={() => updateProvider(draft.provider === 'gemini' ? 'gemini' : 'openai')}
            >
              直连 API
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={draft.provider === 'demo'}
              className={`segmented-btn ${draft.provider === 'demo' ? 'active' : ''}`}
              onClick={() => updateProvider('demo')}
            >
              纯离线
            </button>
          </div>

          {draft.provider === 'bridge' && (
            <p className="settings-desc">
              <strong>零配置、0 花费</strong>：点整理模板自动复制打包好的提示词，粘给你自己免费登录的 DeepSeek / 豆包 / Kimi / ChatGPT / Gemini，再粘回即可自动排版成笔记或闪卡。
            </p>
          )}

          {draft.provider === 'demo' && (
            <p className="settings-desc">
              不调用任何外部 AI，仅作纯粹的离线手写批注、PDF 阅读与 Markdown/LaTeX 笔记软件使用。
            </p>
          )}

          {(draft.provider === 'openai' || draft.provider === 'gemini') && (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="ai-preset-select">
                  服务商预设（含免费额度选项）
                </label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    id="ai-preset-select"
                    className="select-input"
                    style={{ flex: 1, minWidth: 200 }}
                    value={
                      FREE_API_PRESETS.find(
                        (p) =>
                          (p.provider === 'gemini' && draft.provider === 'gemini') ||
                          (p.provider === 'openai' &&
                            draft.provider === 'openai' &&
                            draft.openaiBaseUrl === p.baseUrl)
                      )?.id || 'custom'
                    }
                    onChange={(e) => {
                      const found = FREE_API_PRESETS.find((p) => p.id === e.target.value);
                      if (found) {
                        applyFreePreset(found);
                      } else {
                        updateProvider('openai');
                      }
                    }}
                  >
                    {FREE_API_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}（{p.badge}）
                      </option>
                    ))}
                    <option value="custom">自定义 OpenAI 兼容接口</option>
                  </select>
                  {(() => {
                    const activePreset = FREE_API_PRESETS.find(
                      (p) =>
                        (p.provider === 'gemini' && draft.provider === 'gemini') ||
                        (p.provider === 'openai' &&
                          draft.provider === 'openai' &&
                          draft.openaiBaseUrl === p.baseUrl)
                    );
                    if (!activePreset) return null;
                    return (
                      <a
                        href={activePreset.signupUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="free-preset-link"
                        style={{ flexShrink: 0 }}
                      >
                        <span>获取免费 Key</span>
                        <ExternalLink size={12} />
                      </a>
                    );
                  })()}
                </div>
              </div>

              {draft.provider === 'gemini' ? (
                <div className="two-col-fields">
                  <div className="field-group">
                    <label className="field-label" htmlFor="gemini-key">
                      Gemini API Key
                    </label>
                    <input
                      id="gemini-key"
                      type="password"
                      className="text-input"
                      placeholder="AIza..."
                      value={draft.geminiApiKey}
                      onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="gemini-model">
                      模型
                    </label>
                    <input
                      id="gemini-model"
                      type="text"
                      className="text-input"
                      placeholder="gemini-4-hydrogen"
                      value={draft.geminiModel}
                      onChange={(e) => setDraft({ ...draft, geminiModel: e.target.value })}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="two-col-fields">
                    <div className="field-group">
                      <label className="field-label" htmlFor="openai-key">
                        API Key / Token
                      </label>
                      <input
                        id="openai-key"
                        type="password"
                        className="text-input"
                        placeholder="github_pat_... 或 sk-..."
                        value={draft.openaiApiKey}
                        onChange={(e) => setDraft({ ...draft, openaiApiKey: e.target.value })}
                      />
                    </div>
                    <div className="field-group">
                      <label className="field-label" htmlFor="openai-model">
                        模型 ID
                      </label>
                      <input
                        id="openai-model"
                        type="text"
                        className="text-input"
                        placeholder="openai/gpt-4o-mini"
                        value={draft.openaiModel}
                        onChange={(e) => setDraft({ ...draft, openaiModel: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="openai-url">
                      接口地址（Base URL）
                    </label>
                    <input
                      id="openai-url"
                      type="url"
                      className="text-input"
                      placeholder="https://models.github.ai/inference"
                      value={draft.openaiBaseUrl}
                      onChange={(e) => setDraft({ ...draft, openaiBaseUrl: e.target.value })}
                    />
                  </div>
                </>
              )}

              <button type="submit" className="primary-btn" style={{ alignSelf: 'flex-start' }}>
                保存 AI 配置
              </button>
            </>
          )}
        </form>

        {/* Cross-App Forwarding Guide (Android Web Share Target + iOS Shortcuts) */}
        <section className="settings-card">
          <h2 className="settings-card-title">
            <Share2 size={16} />
            <span>从其他软件转发资料到 Folio</span>
          </h2>
          <p className="settings-desc">
            在微信、知乎、小红书、浏览器、WPS 或相册看到好资料？可以直接一键转发进 Folio 收集箱，最高支持 <strong>100 MB</strong> 单文件附件。
          </p>

          <details className="sync-guide" open>
            <summary>Android / Chrome（原生系统「分享 → Folio」）</summary>
            <ol>
              <li>用 Chrome 或 Edge 打开 Folio 网页版，点右上角菜单选择<strong>「添加到主屏幕 / 安装应用」</strong>。</li>
              <li>安装后，Folio 会自动注册到系统分享菜单（Web Share Target）。</li>
              <li>在任意 App 里选中文字、网页链接、图片、PDF/Word/PPT 或录音，点<strong>「分享 → Folio」</strong>即可自动带内容弹出收集页！</li>
            </ol>
          </details>

          <details className="sync-guide">
            <summary>iPhone / iPad（3 步配置 Apple 快捷指令转发）</summary>
            <ol>
              <li>打开 iPhone / iPad 自带的<strong>「快捷指令」App</strong>，点右上角 <code>+</code> 新建，开启「在共享表单中显示」。</li>
              <li>添加操作<strong>「打开 URL」</strong>，粘贴下方链接，并将对应占位符替换为共享输入（URL 编码后传入）。</li>
              <li>以后在 Safari、微信、备忘录点系统分享 → 选该快捷指令，就会自动跳转到 Folio 并填好标题、链接与正文。</li>
            </ol>
            <div className="share-url-box">
              <code>{shortcutUrlTemplate}</code>
              <button
                type="button"
                className="secondary-btn"
                style={{ minHeight: 30, padding: '0 10px', fontSize: 12, flexShrink: 0 }}
                onClick={handleCopyShortcutUrl}
              >
                {copiedShortcut ? <Check size={12} /> : <ClipboardCopy size={12} />}
                <span>{copiedShortcut ? '已复制' : '复制模板'}</span>
              </button>
            </div>
          </details>
        </section>

        {/* Custom AI Templates Manager */}
        <section className="settings-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <h2 className="settings-card-title">
              <SlidersHorizontal size={16} />
              <span>AI 资料整理模板（{templates.length}）</span>
            </h2>
            <button
              type="button"
              className="secondary-btn"
              style={{ minHeight: 34, padding: '0 10px' }}
              onClick={() => setShowNewTemplate((v) => !v)}
            >
              <Plus size={14} />
              <span>新建自定义模板</span>
            </button>
          </div>

          {showNewTemplate && (
            <form
              onSubmit={handleCreateTemplate}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                padding: 14,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div className="field-group">
                <label className="field-label" htmlFor="new-tpl-name">
                  模板名称
                </label>
                <input
                  id="new-tpl-name"
                  className="text-input"
                  placeholder="例如：考研简答题模板 / 英文精读生词本"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  required
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="new-tpl-format">
                  呈现形态
                </label>
                <select
                  id="new-tpl-format"
                  className="select-input"
                  value={tplFormat}
                  onChange={(e) => setTplFormat(e.target.value as OutputFormat)}
                >
                  <option value="markdown">文档笔记（Markdown + LaTeX）</option>
                  <option value="flashcards">问答闪卡（自动加入遗忘曲线复习）</option>
                  <option value="checklist">可勾选实操清单</option>
                  <option value="terms">概念术语词典卡片</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="new-tpl-desc">
                  一句话说明（选填）
                </label>
                <input
                  id="new-tpl-desc"
                  className="text-input"
                  placeholder="适合什么资料、输出什么效果"
                  value={tplDesc}
                  onChange={(e) => setTplDesc(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="new-tpl-prompt">
                  给 AI 的整理指令（Prompt）
                </label>
                <textarea
                  id="new-tpl-prompt"
                  className="text-area"
                  style={{ minHeight: 84 }}
                  placeholder="写下你希望 AI 按什么结构、语气或角度帮你整理资料..."
                  value={tplPrompt}
                  onChange={(e) => setTplPrompt(e.target.value)}
                  required
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setShowNewTemplate(false)}
                >
                  取消
                </button>
                <button type="submit" className="primary-btn" style={{ minHeight: 40 }}>
                  保存模板
                </button>
              </div>
            </form>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>
                    {tpl.name}{' '}
                    <span className="tag-chip" style={{ marginLeft: 4 }}>
                      {tpl.isBuiltIn ? '内置' : '自定义'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                    {tpl.description}
                  </div>
                </div>
                {!tpl.isBuiltIn && (
                  <button
                    type="button"
                    className="icon-btn danger"
                    onClick={() => onDeleteTemplate(tpl.id)}
                    aria-label={`删除模板 ${tpl.name}`}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Local Backup & Version Info */}
        <section className="settings-card">
          <h2 className="settings-card-title">离线 JSON 备份与迁移</h2>
          <p className="settings-desc">
            除了云同步外，你也可以随时导出完整 JSON 离线备份，或在任意资料详情页导出单篇 Markdown 笔记。
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="secondary-btn" onClick={handleExportJson}>
              <Download size={15} />
              <span>导出完整备份（JSON）</span>
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleImportJson}
            />
            <button
              type="button"
              className="secondary-btn"
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>导入恢复备份</span>
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => void onImportSample()}
            >
              <BookOpen size={15} />
              <span>导入示例 PDF 讲义</span>
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-muted)', paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }}>
            Folio v1.9.1 · MIT Open Source License · 类笔记+ 丝滑压感 PDF 批注 + 跨端稳定引擎
          </div>
        </section>
      </div>
    </div>
  );
}
