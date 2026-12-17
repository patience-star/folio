import React, { useRef, useState } from 'react';
import {
  Check,
  Download,
  KeyRound,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type {
  AIProvider,
  AISettings,
  AITemplate,
  OutputFormat,
  TypographySettings,
} from '../types';
import {
  exportFullBackupJson,
  importFullBackupJson,
  resetDemoData,
  uid,
} from '../lib/db';
import { FONT_PRESETS, FONT_SCALES } from '../lib/typography';

interface SettingsViewProps {
  settings: AISettings;
  typography: TypographySettings;
  templates: AITemplate[];
  onSaveSettings: (next: AISettings) => void;
  onChangeTypography: (next: TypographySettings) => void;
  onAddTemplate: (tpl: AITemplate) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onDataChanged: (toastMessage: string) => Promise<void>;
}

export function SettingsView({
  settings,
  typography,
  templates,
  onSaveSettings,
  onChangeTypography,
  onAddTemplate,
  onDeleteTemplate,
  onDataChanged,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AISettings>(settings);
  const [showNewTemplate, setShowNewTemplate] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplFormat, setTplFormat] = useState<OutputFormat>('markdown');
  const [tplPrompt, setTplPrompt] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const importInputRef = useRef<HTMLInputElement>(null);

  const updateProvider = (provider: AIProvider) => {
    const next = { ...draft, provider };
    setDraft(next);
    onSaveSettings(next);
  };

  const handleSaveAi = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(draft);
    setStatusMsg({ type: 'success', text: 'AI 配置已保存在当前设备本地浏览器中。' });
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
    setStatusMsg({ type: 'success', text: '已导出完整 JSON 备份文件，可传到平板/手机导入恢复。' });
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

  const handleRestoreDemo = async () => {
    await resetDemoData();
    await onDataChanged('已恢复 3 条演示示例资料与闪卡');
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div>
          <h1 className="editorial-page-title">
            设置与数据中心
          </h1>
          <p className="settings-desc" style={{ marginTop: 3 }}>
            本地优先 · 所有资料与 API Key 均仅保存在你的设备浏览器里，不经过第三方服务器。
          </p>
        </div>

        {statusMsg && (
          <div className={`notice-banner ${statusMsg.type}`}>{statusMsg.text}</div>
        )}

        {/* Typography & Font Selection */}
        <section className="settings-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <h2 className="settings-card-title">
              <Type size={16} />
              <span>标题与阅读字体</span>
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

        {/* BYOK AI Provider Config */}
        <form className="settings-card" onSubmit={handleSaveAi}>
          <h2 className="settings-card-title">
            <KeyRound size={16} />
            <span>AI 引擎配置（BYOK 自带密钥）</span>
          </h2>

          <div className="segmented" role="tablist">
            {(
              [
                ['demo', '免 Key 演示'],
                ['gemini', 'Gemini 官方'],
                ['openai', 'OpenAI 兼容'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={draft.provider === key}
                className={`segmented-btn ${draft.provider === key ? 'active' : ''}`}
                onClick={() => updateProvider(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {draft.provider === 'demo' && (
            <p className="settings-desc">
              当前处于<strong>免 Key 演示模式</strong>：无需配置任何 API Key 即可完整体验 6 套资料整理模板和闪卡复习。切换到 Gemini 或 OpenAI 兼容模式后，即可用真实多模态大模型深度解析你的拍照书页、截图、网页链接和 PDF。
            </p>
          )}

          {draft.provider === 'gemini' && (
            <>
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
                  模型名称（推荐多模态模型）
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
              <p className="settings-desc">
                推荐使用 <code>gemini-4-hydrogen</code> 或 <code>gemini-3.5-flash-lite</code>，原生支持直接看拍照书页、读 PDF 附件和解析网页链接。
              </p>
              <button type="submit" className="primary-btn" style={{ alignSelf: 'flex-start' }}>
                保存 Gemini 配置
              </button>
            </>
          )}

          {draft.provider === 'openai' && (
            <>
              <div className="field-group">
                <label className="field-label" htmlFor="openai-url">
                  Base URL（支持 DeepSeek / 通义千问 / OpenRouter / Ollama）
                </label>
                <input
                  id="openai-url"
                  type="url"
                  className="text-input"
                  placeholder="https://api.openai.com/v1"
                  value={draft.openaiBaseUrl}
                  onChange={(e) => setDraft({ ...draft, openaiBaseUrl: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="openai-key">
                  API Key
                </label>
                <input
                  id="openai-key"
                  type="password"
                  className="text-input"
                  placeholder="sk-..."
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
                  placeholder="gpt-4o-mini / deepseek-chat / qwen-vl-max"
                  value={draft.openaiModel}
                  onChange={(e) => setDraft({ ...draft, openaiModel: e.target.value })}
                />
              </div>
              <button type="submit" className="primary-btn" style={{ alignSelf: 'flex-start' }}>
                保存接口配置
              </button>
            </>
          )}
        </form>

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
                  <option value="markdown">文档笔记（Markdown）</option>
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

        {/* Backup & Open Source Info */}
        <section className="settings-card">
          <h2 className="settings-card-title">本地数据备份与迁移</h2>
          <p className="settings-desc">
            v1.0 采用纯本地 IndexedDB 存储。你可以随时导出完整 JSON 备份在手机与平板之间迁移，或在任意资料详情页导出 Markdown 笔记。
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
            <button type="button" className="secondary-btn" onClick={handleRestoreDemo}>
              <RotateCcw size={15} />
              <span>重置演示数据</span>
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-muted)', paddingTop: 6, borderTop: '1px solid var(--border-hairline)' }}>
            Folio v0.1.0 · MIT Open Source License · 规划中：v1.5 多端云同步 / v2.0 AI 学习私教 Agent
          </div>
        </section>
      </div>
    </div>
  );
}
