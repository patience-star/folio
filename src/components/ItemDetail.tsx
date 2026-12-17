import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type { AITemplate, Flashcard, StudyItem, StudyOutput } from '../types';
import { MarkdownView } from './MarkdownView';
import { exportItemToMarkdown } from '../lib/db';

interface ItemDetailProps {
  item: StudyItem;
  outputs: StudyOutput[];
  cards: Flashcard[];
  templates: AITemplate[];
  organizingTemplateId: string | null;
  aiError: string | null;
  onBack: () => void;
  onToggleStar: (item: StudyItem) => void;
  onDelete: (itemId: string) => void;
  onRunTemplate: (item: StudyItem, template: AITemplate) => Promise<void>;
  onToggleChecklist: (output: StudyOutput, entryId: string) => void;
  onJumpToReview: () => void;
}

export function ItemDetail({
  item,
  outputs,
  cards,
  templates,
  organizingTemplateId,
  aiError,
  onBack,
  onToggleStar,
  onDelete,
  onRunTemplate,
  onToggleChecklist,
  onJumpToReview,
}: ItemDetailProps) {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || 'tpl-structured-notes'
  );
  const [tabPref, setTabPref] = useState<{ itemId: string; outputCount: number; tab: string } | null>(
    null
  );

  const defaultTab = outputs.length > 0 ? outputs[0].id : 'source';
  const activeTab =
    tabPref && tabPref.itemId === item.id && tabPref.outputCount === outputs.length
      ? tabPref.tab
      : defaultTab;

  const setActiveTab = (tab: string) => {
    setTabPref({ itemId: item.id, outputCount: outputs.length, tab });
  };

  const generatedByTemplate = useMemo(() => {
    const map = new Map<string, StudyOutput>();
    for (const o of outputs) {
      map.set(o.templateId, o);
    }
    return map;
  }, [outputs]);

  const activeOutput = outputs.find((o) => o.id === activeTab);
  const selectedTemplate =
    templates.find((t) => t.id === selectedTemplateId) || templates[0];
  const isBusy = organizingTemplateId !== null;

  const handleExportMarkdown = () => {
    const md = exportItemToMarkdown(item, outputs, cards);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${item.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="detail-wrap">
      <header className="detail-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="icon-btn mobile-only-back"
            onClick={onBack}
            aria-label="返回列表"
          >
            <ArrowLeft size={18} />
            <span>收集箱</span>
          </button>
          <span className={`status-dot-tag ${item.status}`}>
            {item.status === 'organized' ? '已整理' : '待整理'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onToggleStar(item)}
            aria-label={item.starred ? '取消星标' : '标星收藏'}
            title={item.starred ? '取消星标' : '标星收藏'}
          >
            <Star
              size={17}
              fill={item.starred ? '#18181B' : 'none'}
              color={item.starred ? '#18181B' : 'currentColor'}
            />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleExportMarkdown}
            aria-label="导出 Markdown"
            title="导出 Markdown"
          >
            <Download size={17} />
          </button>
          <button
            type="button"
            className="icon-btn danger"
            onClick={() => {
              if (window.confirm(`确定删除「${item.title}」及其生成的笔记和闪卡吗？`)) {
                onDelete(item.id);
              }
            }}
            aria-label="删除资料"
            title="删除资料"
          >
            <Trash2 size={17} />
          </button>
        </div>
      </header>

      <div className="detail-scroll">
        <div className="detail-inner">
          {/* Header & Tags */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h1 className="detail-heading">{item.title}</h1>
            <div className="item-meta-row">
              {item.tags.map((tag) => (
                <span key={tag} className="tag-chip">
                  #{tag}
                </span>
              ))}
              {cards.length > 0 && (
                <span className="source-badge">
                  <Layers size={12} /> {cards.length} 张闪卡
                </span>
              )}
            </div>
            {item.sourceUrl && (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="detail-source-link"
              >
                <ExternalLink size={13} />
                <span>{item.sourceUrl}</span>
              </a>
            )}
          </div>

          {/* AI Template Transformation Studio */}
          <section className="ai-studio-box" aria-label="AI 资料整理引擎">
            <div className="ai-studio-head">
              <div className="ai-studio-title">
                <Sparkles size={15} />
                <span>AI 整理模板引擎 · 一份资料可转为多种形态</span>
              </div>
            </div>

            <div className="template-grid">
              {templates.map((tpl) => {
                const existing = generatedByTemplate.get(tpl.id);
                const isSelected = selectedTemplate?.id === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className={`tpl-chip ${isSelected ? 'selected' : ''} ${
                      existing ? 'generated' : ''
                    }`}
                    disabled={isBusy}
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      if (existing) {
                        setActiveTab(existing.id);
                      }
                    }}
                  >
                    {existing && <Check size={13} />}
                    <span>{tpl.shortName || tpl.name}</span>
                  </button>
                );
              })}
            </div>

            {selectedTemplate && (
              <div className="ai-action-row">
                <span style={{ fontSize: 12.5, color: 'var(--ink-muted)', flex: '1 1 220px' }}>
                  {selectedTemplate.description}
                </span>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={isBusy}
                  onClick={() => onRunTemplate(item, selectedTemplate)}
                >
                  {isBusy ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      <span>正在整理...</span>
                    </>
                  ) : generatedByTemplate.has(selectedTemplate.id) ? (
                    <>
                      <RotateCcw size={15} />
                      <span>重新生成「{selectedTemplate.shortName}」</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={15} />
                      <span>生成「{selectedTemplate.shortName}」</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {aiError && <div className="notice-banner error">{aiError}</div>}
          </section>

          {/* Output Tabs */}
          <div className="output-tabs" role="tablist">
            {outputs.map((out) => (
              <button
                key={out.id}
                type="button"
                role="tab"
                aria-selected={activeTab === out.id}
                className={`output-tab ${activeTab === out.id ? 'active' : ''}`}
                onClick={() => setActiveTab(out.id)}
              >
                <span>{out.templateName}</span>
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'source'}
              className={`output-tab ${activeTab === 'source' ? 'active' : ''}`}
              onClick={() => setActiveTab('source')}
            >
              <FileText size={14} />
              <span>原始资料</span>
            </button>
          </div>

          {/* Active Tab Content */}
          {activeTab === 'source' || !activeOutput ? (
            <div className="output-panel">
              {item.sourceType === 'image' && item.mediaDataUrl && (
                <img
                  src={item.mediaDataUrl}
                  alt={item.title}
                  className="source-image-preview"
                />
              )}
              {item.sourceType === 'pdf' && item.mediaFileName && (
                <div className="notice-banner">
                  <FileText size={15} />
                  <span>PDF 附件：{item.mediaFileName}</span>
                </div>
              )}
              <div className="raw-text-box">
                {item.rawContent || '（该资料为图片/PDF 附件，可直接点击上方 AI 模板进行识别与整理）'}
              </div>
            </div>
          ) : activeOutput.format === 'markdown' ? (
            <div className="output-panel">
              <MarkdownView content={activeOutput.markdown || ''} />
            </div>
          ) : activeOutput.format === 'checklist' ? (
            <div className="output-panel">
              <div className="checklist-list">
                {(activeOutput.checklist || []).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`checklist-item ${entry.done ? 'is-done' : ''}`}
                    onClick={() => onToggleChecklist(activeOutput, entry.id)}
                  >
                    <span className="checklist-box">
                      {entry.done && <Check size={13} strokeWidth={2.5} />}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div className="checklist-text">{entry.text}</div>
                      {entry.note && <div className="checklist-note">{entry.note}</div>}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : activeOutput.format === 'terms' ? (
            <div className="output-panel">
              <div className="term-grid">
                {(activeOutput.terms || []).map((t, i) => (
                  <div key={i} className="term-card">
                    <div className="term-header">
                      <span className="term-word">{t.term}</span>
                      {t.subtitle && <span className="term-sub">{t.subtitle}</span>}
                    </div>
                    <div className="term-def">{t.definition}</div>
                    {t.example && <div className="term-example">{t.example}</div>}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="output-panel">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <span style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                  {activeOutput.summary || `共 ${cards.length} 张问答闪卡`}
                </span>
                {cards.length > 0 && (
                  <button type="button" className="secondary-btn" onClick={onJumpToReview}>
                    <Layers size={14} />
                    <span>去复习页刷卡</span>
                  </button>
                )}
              </div>
              <div className="flashcard-preview-list">
                {cards.map((c, idx) => (
                  <div key={c.id} className="flashcard-mini">
                    <div className="flashcard-mini-q">
                      Q{idx + 1}. {c.front}
                    </div>
                    <div className="flashcard-mini-a">{c.back}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
