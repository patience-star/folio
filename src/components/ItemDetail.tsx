import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  MessageCircleQuestion,
  Mic,
  Paperclip,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type { AITemplate, Flashcard, StudyItem, StudyOutput } from '../types';
import { InlineRichText, MarkdownView } from './MarkdownView';
import { exportItemToMarkdown, getMediaBlobsForItem } from '../lib/db';
import { formatFileSize } from '../lib/media';

interface ItemDetailProps {
  item: StudyItem;
  outputs: StudyOutput[];
  cards: Flashcard[];
  templates: AITemplate[];
  qaCount: number;
  organizingTemplateId: string | null;
  aiError: string | null;
  isBridgeMode: boolean;
  onBack: () => void;
  onToggleStar: (item: StudyItem) => void;
  onDelete: (itemId: string) => void;
  onRunTemplate: (item: StudyItem, template: AITemplate) => Promise<void>;
  onOpenBridge: (item: StudyItem, template: AITemplate) => void;
  onToggleChecklist: (output: StudyOutput, entryId: string) => void;
  onJumpToReview: () => void;
  onOpenQA: () => void;
}

interface LoadedMediaEntry {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
}

export function ItemDetail({
  item,
  outputs,
  cards,
  templates,
  qaCount,
  organizingTemplateId,
  aiError,
  isBridgeMode,
  onBack,
  onToggleStar,
  onDelete,
  onRunTemplate,
  onOpenBridge,
  onToggleChecklist,
  onJumpToReview,
  onOpenQA,
}: ItemDetailProps) {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || 'tpl-structured-notes'
  );
  const [tabPref, setTabPref] = useState<{ itemId: string; outputCount: number; tab: string } | null>(
    null
  );
  const [loadedMedia, setLoadedMedia] = useState<{
    itemId: string;
    entries: LoadedMediaEntry[];
  }>({ itemId: '', entries: [] });

  useEffect(() => {
    let active = true;
    const createdUrls: string[] = [];

    getMediaBlobsForItem(item.id)
      .then((records) => {
        if (!active) return;
        const entries: LoadedMediaEntry[] = records.map((rec) => {
          const url = URL.createObjectURL(rec.blob);
          createdUrls.push(url);
          return {
            id: rec.id,
            name: rec.name,
            mimeType: rec.mimeType,
            sizeBytes: rec.sizeBytes,
            url,
          };
        });
        setLoadedMedia({ itemId: item.id, entries });
      })
      .catch(() => {
        if (active) setLoadedMedia({ itemId: item.id, entries: [] });
      });

    return () => {
      active = false;
      for (const u of createdUrls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [item.id]);

  const itemMediaBlobs = useMemo(
    () => (loadedMedia.itemId === item.id ? loadedMedia.entries : []),
    [loadedMedia, item.id]
  );

  const imageAttachments = useMemo(() => {
    const fromAttachments = (item.attachments || []).filter(
      (a) => a.mimeType.startsWith('image/') && a.previewDataUrl
    );
    if (fromAttachments.length > 0) {
      return fromAttachments.map((a) => ({
        id: a.id,
        name: a.name,
        src: a.previewDataUrl!,
        sizeBytes: a.sizeBytes,
      }));
    }
    if (item.sourceType === 'image' && item.mediaDataUrl) {
      return [
        {
          id: 'legacy-img',
          name: item.mediaFileName || item.title,
          src: item.mediaDataUrl,
          sizeBytes: 0,
        },
      ];
    }
    return [];
  }, [item]);

  const audioEntries = useMemo(
    () => itemMediaBlobs.filter((m) => m.mimeType.startsWith('audio/')),
    [itemMediaBlobs]
  );

  const docEntries = useMemo(
    () => itemMediaBlobs.filter((m) => !m.mimeType.startsWith('audio/') && !m.mimeType.startsWith('image/')),
    [itemMediaBlobs]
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

  const dateLabel = new Date(item.updatedAt).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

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
        <div className="detail-topbar-left">
          <button
            type="button"
            className="icon-btn mobile-only-back"
            onClick={onBack}
            aria-label="返回列表"
          >
            <ArrowLeft size={17} />
            <span>收集箱</span>
          </button>
          <span className={`status-dot-tag ${item.status}`}>
            {item.status === 'organized' ? '已整理' : '待整理'}
          </span>
          <span className="detail-date-stamp">{dateLabel}</span>
        </div>

        <div className="detail-topbar-actions">
          <button
            type="button"
            className="ask-ai-pill"
            onClick={onOpenQA}
            aria-label="不懂随手问 AI"
          >
            <MessageCircleQuestion size={14} />
            <span>问 AI</span>
            {qaCount > 0 && <span className="ask-ai-count">{qaCount}</span>}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onToggleStar(item)}
            aria-label={item.starred ? '取消星标' : '标星收藏'}
            title={item.starred ? '取消星标' : '标星收藏'}
          >
            <Star
              size={16}
              fill={item.starred ? 'var(--ink-primary)' : 'none'}
              color={item.starred ? 'var(--ink-primary)' : 'currentColor'}
            />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleExportMarkdown}
            aria-label="导出 Markdown"
            title="导出 Markdown"
          >
            <Download size={16} />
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
            <Trash2 size={16} />
          </button>
        </div>
      </header>

      <div className="detail-scroll">
        <div className="detail-sheet">
          {/* LaTeX Monograph Title Block */}
          <header className="latex-title-block">
            <h1 className="detail-heading">{item.title}</h1>
            <div className="detail-meta-strip">
              {item.tags.map((tag) => (
                <span key={tag} className="editorial-tag">
                  #{tag}
                </span>
              ))}
              {cards.length > 0 && (
                <button
                  type="button"
                  className="editorial-tag is-interactive"
                  onClick={onJumpToReview}
                >
                  <Layers size={11} />
                  <span>{cards.length} 张闪卡</span>
                </button>
              )}
              {item.sourceUrl && (
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="editorial-tag is-interactive"
                >
                  <ExternalLink size={11} />
                  <span>查看原文</span>
                </a>
              )}
            </div>
          </header>

          {/* Compact Editorial AI Studio Strip */}
          <section className="ai-studio-strip" aria-label="AI 资料整理引擎">
            <div className="ai-studio-top">
              <span className="ai-studio-label">
                <Sparkles size={13} />
                <span>AI 模板整理</span>
              </span>
              {selectedTemplate && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {!isBridgeMode && (
                    <button
                      type="button"
                      className="tpl-chip"
                      disabled={isBusy}
                      title="不用 API Key，复制到自己的免费 DeepSeek / 豆包 / ChatGPT / Gemini 整理"
                      onClick={() => onOpenBridge(item, selectedTemplate)}
                    >
                      <span>网页桥接</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="ai-run-pill"
                    disabled={isBusy}
                    onClick={() => onRunTemplate(item, selectedTemplate)}
                  >
                    {isBusy ? (
                      <>
                        <Loader2 size={13} className="spin" />
                        <span>整理中…</span>
                      </>
                    ) : isBridgeMode ? (
                      <>
                        <Sparkles size={12} />
                        <span>用免费网页 AI 整理「{selectedTemplate.shortName}」</span>
                      </>
                    ) : generatedByTemplate.has(selectedTemplate.id) ? (
                      <>
                        <RotateCcw size={12} />
                        <span>重新生成「{selectedTemplate.shortName}」</span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={12} />
                        <span>生成「{selectedTemplate.shortName}」</span>
                      </>
                    )}
                  </button>
                </div>
              )}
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
                    title={tpl.description}
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      if (existing) {
                        setActiveTab(existing.id);
                      }
                    }}
                  >
                    {existing && <Check size={12} />}
                    <span>{tpl.shortName || tpl.name}</span>
                  </button>
                );
              })}
            </div>

            {selectedTemplate && (
              <div className="ai-studio-hint">{selectedTemplate.description}</div>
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
              <FileText size={13} />
              <span>原始资料</span>
            </button>
          </div>

          {/* Active Tab Content */}
          {activeTab === 'source' || !activeOutput ? (
            <div className="output-panel">
              {imageAttachments.length === 1 && (
                <img
                  src={imageAttachments[0].src}
                  alt={imageAttachments[0].name || item.title}
                  className="source-image-preview"
                />
              )}

              {imageAttachments.length > 1 && (
                <div className="detail-gallery" aria-label={`共 ${imageAttachments.length} 张图片附件`}>
                  {imageAttachments.map((img, idx) => (
                    <figure key={img.id} className="detail-gallery-item">
                      <img src={img.src} alt={img.name || `图 ${idx + 1}`} />
                      <figcaption>
                        图 {idx + 1} · {img.name}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}

              {audioEntries.map((aud) => (
                <div key={aud.id} className="attachment-file-bar is-audio">
                  <div className="attachment-file-row">
                    <div className="attachment-file-meta">
                      <Mic size={15} />
                      <span className="attachment-file-name">{aud.name}</span>
                      <span className="attachment-file-size">{formatFileSize(aud.sizeBytes)}</span>
                    </div>
                    <a
                      href={aud.url}
                      download={aud.name}
                      className="secondary-btn"
                      style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                    >
                      <Download size={13} />
                      <span>下载录音</span>
                    </a>
                  </div>
                  <audio controls src={aud.url} style={{ width: '100%' }} />
                </div>
              ))}

              {docEntries.map((doc) => (
                <div key={doc.id} className="attachment-file-bar">
                  <div className="attachment-file-meta">
                    <Paperclip size={15} />
                    <span className="attachment-file-name">{doc.name}</span>
                    <span className="attachment-file-size">{formatFileSize(doc.sizeBytes)}</span>
                  </div>
                  <a
                    href={doc.url}
                    download={doc.name}
                    className="secondary-btn"
                    style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                  >
                    <Download size={13} />
                    <span>下载原件</span>
                  </a>
                </div>
              ))}

              {docEntries.length === 0 &&
                audioEntries.length === 0 &&
                (item.sourceType === 'pdf' || item.sourceType === 'document' || item.sourceType === 'audio') &&
                item.mediaFileName && (
                  <div className="notice-banner">
                    <FileText size={15} />
                    <span>
                      附件：{item.mediaFileName}（已提取正文供多端同步，原件仅保存在上传设备本地大附件库）
                    </span>
                  </div>
                )}

              <div className="raw-text-box">
                {item.rawContent ? (
                  <MarkdownView content={item.rawContent} />
                ) : (
                  <p className="latex-p">
                    （该资料为图片、文档或音频附件，可直接点击上方 AI 模板进行识别与整理）
                  </p>
                )}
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
                      {entry.done && <Check size={12} strokeWidth={2.5} />}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div className="checklist-text">
                        <InlineRichText text={entry.text} />
                      </div>
                      {entry.note && (
                        <div className="checklist-note">
                          <InlineRichText text={entry.note} />
                        </div>
                      )}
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
                      {t.subtitle && (
                        <span className="term-sub">
                          <InlineRichText text={t.subtitle} />
                        </span>
                      )}
                    </div>
                    <div className="term-def">
                      <InlineRichText text={t.definition} />
                    </div>
                    {t.example && (
                      <div className="term-example">
                        <InlineRichText text={t.example} />
                      </div>
                    )}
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
                    <span>前往复习页刷卡</span>
                  </button>
                )}
              </div>
              <div className="flashcard-preview-list">
                {cards.map((c, idx) => (
                  <div key={c.id} className="flashcard-mini">
                    <div className="flashcard-mini-q">
                      <span className="card-num">0{idx + 1}</span>
                      <span>
                        <InlineRichText text={c.front} />
                      </span>
                    </div>
                    <div className="flashcard-mini-a">
                      <MarkdownView content={c.back} />
                    </div>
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
