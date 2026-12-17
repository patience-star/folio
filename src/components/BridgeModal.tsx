import { useMemo, useState } from 'react';
import { Check, ClipboardCopy, ExternalLink, Sparkles, X } from 'lucide-react';
import type { AITemplate, StudyItem } from '../types';
import {
  buildBridgePrompt,
  parseBridgeResponse,
  WEB_AI_PORTALS,
  type AIOrganizeResult,
} from '../lib/ai';

interface BridgeModalProps {
  item: StudyItem;
  template: AITemplate;
  onImportResult: (result: AIOrganizeResult) => Promise<void>;
  onClose: () => void;
}

export function BridgeModal({
  item,
  template,
  onImportResult,
  onClose,
}: BridgeModalProps) {
  const prompt = useMemo(() => buildBridgePrompt(item, template), [item, template]);
  const [copied, setCopied] = useState(false);
  const [pastedReply, setPastedReply] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setError('浏览器拦截了自动复制，请手动全选下方提示词复制。');
    }
  };

  const handlePasteFromClipboard = async () => {
    setError('');
    try {
      const text = await navigator.clipboard.readText();
      if (text) setPastedReply(text);
    } catch {
      setError('请长按输入框手动粘贴网页 AI 的回复。');
    }
  };

  const handleImport = async () => {
    setError('');
    setSaving(true);
    try {
      const result = parseBridgeResponse(pastedReply, template);
      await onImportResult(result);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入解析失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="免费网页 AI 账号桥接整理"
    >
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">免费网页 AI 桥接 · {template.shortName}</h2>
            <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
              0 元免 API Key · 直接用你自己登录的免费网页 AI / App 账号整理
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Step 1: Copy packaged prompt */}
          <div className="bridge-step">
            <div className="bridge-step-head">
              <span className="bridge-step-num">1</span>
              <span>一键复制打包好的「资料 + 模板提示词」</span>
            </div>
            <button type="button" className="primary-btn" style={{ width: '100%' }} onClick={handleCopyPrompt}>
              {copied ? <Check size={16} /> : <ClipboardCopy size={16} />}
              <span>{copied ? '已复制到剪贴板！' : `复制「${template.name}」提示词（${prompt.length} 字）`}</span>
            </button>
          </div>

          {/* Step 2: Open user's own free web AI */}
          <div className="bridge-step">
            <div className="bridge-step-head">
              <span className="bridge-step-num">2</span>
              <span>打开你常用的免费 AI 粘贴发送（图片/附件也可直接发给它）</span>
            </div>
            <div className="bridge-portal-row">
              {WEB_AI_PORTALS.map((portal) => (
                <a
                  key={portal.name}
                  href={portal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bridge-portal-chip"
                >
                  <span>{portal.name}</span>
                  <ExternalLink size={11} />
                </a>
              ))}
            </div>
          </div>

          {/* Step 3: Paste reply back into Folio */}
          <div className="bridge-step">
            <div className="bridge-step-head" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="bridge-step-num">3</span>
                <span>把 AI 生成的回答粘回这里，自动排版成笔记/闪卡</span>
              </div>
              <button
                type="button"
                className="secondary-btn"
                style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                onClick={handlePasteFromClipboard}
              >
                读取剪贴板
              </button>
            </div>
            <textarea
              className="text-area"
              style={{ minHeight: 135 }}
              placeholder="长按粘贴 DeepSeek / 豆包 / Kimi / ChatGPT / Gemini 的完整回复…"
              value={pastedReply}
              onChange={(e) => setPastedReply(e.target.value)}
            />
          </div>

          {error && <div className="notice-banner error">{error}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={!pastedReply.trim() || saving}
            onClick={handleImport}
          >
            <Sparkles size={15} />
            <span>解析并导入 Folio</span>
          </button>
        </div>
      </div>
    </div>
  );
}
