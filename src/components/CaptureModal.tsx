import React, { useRef, useState } from 'react';
import {
  Camera,
  FileText,
  Globe,
  Loader2,
  Sparkles,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type { AITemplate, SourceType, StudyItem } from '../types';
import { compressImageFile, processPdfFile } from '../lib/media';
import { uid } from '../lib/db';

interface CaptureModalProps {
  templates: AITemplate[];
  onClose: () => void;
  onSave: (item: StudyItem, immediateTemplateId?: string) => Promise<void>;
}

export function CaptureModal({ templates, onClose, onSave }: CaptureModalProps) {
  const [sourceType, setSourceType] = useState<SourceType>('text');
  const [title, setTitle] = useState('');
  const [rawContent, setRawContent] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [tagsText, setTagsText] = useState('');

  const [mediaDataUrl, setMediaDataUrl] = useState<string | undefined>();
  const [mediaMimeType, setMediaMimeType] = useState<string | undefined>();
  const [mediaFileName, setMediaFileName] = useState<string | undefined>();
  const [mediaInfo, setMediaInfo] = useState('');
  const [processingFile, setProcessingFile] = useState(false);

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || 'tpl-structured-notes'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const imageInputRef = useRef<HTMLInputElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setProcessingFile(true);
    try {
      const result = await compressImageFile(file);
      setMediaDataUrl(result.dataUrl);
      setMediaMimeType(result.mimeType);
      setMediaFileName(file.name);
      setMediaInfo(`已端侧压缩为 ${result.width}×${result.height} · ${result.sizeKB} KB`);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, '') || '拍照学习资料');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '图片处理失败');
    } finally {
      setProcessingFile(false);
    }
  };

  const handlePdfPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setProcessingFile(true);
    try {
      const result = await processPdfFile(file);
      setMediaDataUrl(result.dataUrl);
      setMediaMimeType('application/pdf');
      setMediaFileName(file.name);
      if (result.extractedText) {
        setRawContent(result.extractedText);
      }
      setMediaInfo(
        `已读取 ${result.pageCount || '?'} 页 · ${result.sizeKB} KB${
          result.extractedText ? '（文本已提取）' : '（扫描件将直接交给多模态 AI 识别）'
        }`
      );
      if (!title.trim()) {
        setTitle(file.name.replace(/\.pdf$/i, '') || 'PDF 学习文档');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF 读取失败');
    } finally {
      setProcessingFile(false);
    }
  };

  const buildItem = (): StudyItem | null => {
    setError('');
    if (sourceType === 'text' && !rawContent.trim()) {
      setError('请粘贴一段文字或学习笔记');
      return null;
    }
    if (sourceType === 'url' && !sourceUrl.trim()) {
      setError('请输入网页链接（如 https://...）');
      return null;
    }
    if (sourceType === 'image' && !mediaDataUrl) {
      setError('请先拍照或选择一张截图/书页图片');
      return null;
    }
    if (sourceType === 'pdf' && !mediaFileName && !rawContent.trim()) {
      setError('请先上传一份 PDF 文件');
      return null;
    }

    const derivedTitle =
      title.trim() ||
      (sourceType === 'url'
        ? sourceUrl.replace(/^https?:\/\//, '').slice(0, 42)
        : rawContent.trim().split('\n')[0]?.slice(0, 36)) ||
      mediaFileName ||
      '未命名学习资料';

    const parsedTags = tagsText
      .split(/[,，\s#]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 5);

    const now = Date.now();
    return {
      id: uid('item'),
      title: derivedTitle,
      sourceType,
      sourceUrl: sourceType === 'url' ? sourceUrl.trim() : undefined,
      rawContent: rawContent.trim(),
      mediaDataUrl: sourceType === 'image' || sourceType === 'pdf' ? mediaDataUrl : undefined,
      mediaMimeType: sourceType === 'image' || sourceType === 'pdf' ? mediaMimeType : undefined,
      mediaFileName: sourceType === 'image' || sourceType === 'pdf' ? mediaFileName : undefined,
      tags: parsedTags.length ? parsedTags : ['待整理'],
      status: 'inbox',
      starred: false,
      createdAt: now,
      updatedAt: now,
    };
  };

  const handleSubmit = async (runAiNow: boolean) => {
    const item = buildItem();
    if (!item) return;
    setSubmitting(true);
    try {
      await onSave(item, runAiNow ? selectedTemplateId : undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="快速收集学习资料">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">快速收集资料</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Source Type Switcher */}
          <div className="source-type-tabs" role="tablist">
            {(
              [
                ['text', '文字', Type],
                ['url', '链接', Globe],
                ['image', '拍照/图', Camera],
                ['pdf', 'PDF', FileText],
              ] as const
            ).map(([type, label, Icon]) => (
              <button
                key={type}
                type="button"
                role="tab"
                aria-selected={sourceType === type}
                className={`source-type-btn ${sourceType === type ? 'active' : ''}`}
                onClick={() => {
                  setSourceType(type);
                  setError('');
                }}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="capture-title">
              标题（选填，留空自动提取）
            </label>
            <input
              id="capture-title"
              type="text"
              className="text-input"
              placeholder="例如：操作系统死锁的四个必要条件"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          {sourceType === 'url' && (
            <div className="field-group">
              <label className="field-label" htmlFor="capture-url">
                网页 / 文章链接
              </label>
              <input
                id="capture-url"
                type="url"
                className="text-input"
                placeholder="https://example.com/article"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
              />
            </div>
          )}

          {sourceType === 'image' && (
            <div className="field-group">
              <label className="field-label">拍照拍书页或选择截图</label>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleImagePick}
              />
              <button
                type="button"
                className="upload-dropzone"
                onClick={() => imageInputRef.current?.click()}
                disabled={processingFile}
              >
                {processingFile ? (
                  <Loader2 size={22} className="spin" />
                ) : (
                  <Camera size={22} />
                )}
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  {mediaDataUrl ? '点击更换图片 / 重新拍照' : '点击拍照或从相册上传截图'}
                </span>
                <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {mediaInfo || '自动在本地压缩至 1600px 以内，省流量且识别更快'}
                </span>
              </button>
              {mediaDataUrl && (
                <img src={mediaDataUrl} alt="已选图片预览" className="source-image-preview" />
              )}
            </div>
          )}

          {sourceType === 'pdf' && (
            <div className="field-group">
              <label className="field-label">上传 PDF 课件或论文</label>
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                style={{ display: 'none' }}
                onChange={handlePdfPick}
              />
              <button
                type="button"
                className="upload-dropzone"
                onClick={() => pdfInputRef.current?.click()}
                disabled={processingFile}
              >
                {processingFile ? <Loader2 size={22} className="spin" /> : <Upload size={22} />}
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  {mediaFileName ? mediaFileName : '选择本地 PDF 文件'}
                </span>
                <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {mediaInfo || '本地提取前 20 页文本；6MB 以内同时保留原件供 Gemini 多模态直读'}
                </span>
              </button>
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="capture-content">
              {sourceType === 'text'
                ? '学习内容 / 摘录'
                : sourceType === 'url'
                  ? '补充正文或想法（选填；使用 Gemini 时可自动读链接）'
                  : '补充说明或提取文本（选填）'}
            </label>
            <textarea
              id="capture-content"
              className="text-area"
              placeholder={
                sourceType === 'text'
                  ? '粘贴文章片段、课堂笔记、论文摘要或灵感...'
                  : '可以顺手补充你最想弄懂的问题，帮助 AI 更有针对性地整理...'
              }
              value={rawContent}
              onChange={(e) => setRawContent(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="capture-tags">
              标签（选填，用空格或逗号分隔）
            </label>
            <input
              id="capture-tags"
              type="text"
              className="text-input"
              placeholder="例如：考研 计算机网络 重点"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="capture-tpl">
              保存后立即按此模板 AI 整理
            </label>
            <select
              id="capture-tpl"
              className="select-input"
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
            >
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} — {tpl.description.slice(0, 22)}
                </option>
              ))}
            </select>
          </div>

          {error && <div className="notice-banner error">{error}</div>}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="secondary-btn"
            disabled={submitting || processingFile}
            onClick={() => handleSubmit(false)}
          >
            先存收集箱
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={submitting || processingFile}
            onClick={() => handleSubmit(true)}
          >
            {submitting ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
            <span>保存并 AI 整理</span>
          </button>
        </div>
      </div>
    </div>
  );
}
