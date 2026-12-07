import { useId, useState } from "react";

const feedbackKey = "finscope.agent.feedback";
type Feedback = { runId: string; note: string; savedAt: string };

function readFeedback(): Feedback[] {
  const value: unknown = JSON.parse(localStorage.getItem(feedbackKey) ?? "[]");
  return Array.isArray(value) ? value : [];
}

export default function ChatReplyActions({ runId, text, retry, busy }: {
  runId: string; text: string; retry: () => void; busy: boolean;
}) {
  const id = useId();
  const [status, setStatus] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [note, setNote] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("已复制");
    } catch {
      setStatus("复制失败，请选择正文手动复制。");
    }
  }

  function openFeedback() {
    setStatus("");
    try { setNote(readFeedback().find(item => item.runId === runId)?.note ?? ""); }
    catch { setNote(""); }
    setFeedbackOpen(true);
  }

  function saveFeedback() {
    if (!note.trim()) return;
    try {
      const previous = readFeedback().filter(item => item.runId !== runId);
      const entry = { runId, note: note.trim(), savedAt: new Date().toISOString() };
      localStorage.setItem(feedbackKey, JSON.stringify([...previous.slice(-49), entry]));
      setFeedbackOpen(false);
      setStatus("反馈已保存在本机");
    } catch {
      setStatus("无法保存反馈，请重试。");
    }
  }

  return <>
    <div className="fs-chat-reply-actions" role="group" aria-label="回复操作">
      <button type="button" disabled={!text} onClick={() => void copy()}>
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
          <path d="M10.5 4.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2" />
          <rect x="5.5" y="4.5" width="8" height="10" rx="1" />
        </svg>
        复制
      </button>
      <button type="button" disabled={busy} onClick={retry}><span aria-hidden="true">↻</span>重试</button>
      <button type="button" aria-expanded={feedbackOpen} aria-controls={feedbackOpen ? id : undefined}
        onClick={() => feedbackOpen ? setFeedbackOpen(false) : openFeedback()}><span aria-hidden="true">⚐</span>反馈问题</button>
    </div>
    {status && <p className="fs-chat-action-status" role="status">{status}</p>}
    {feedbackOpen && <form id={id} className="fs-chat-feedback" onSubmit={event => { event.preventDefault(); saveFeedback(); }}>
      <label htmlFor={`${id}-note`}>描述这条回复的问题</label>
      <textarea autoFocus id={`${id}-note`} rows={2} maxLength={500} placeholder="例如：金额与面板不一致" value={note}
        onChange={event => setNote(event.target.value)} />
      <div>
        <small>仅保存在当前浏览器</small>
        <button type="button" onClick={() => setFeedbackOpen(false)}>取消</button>
        <button type="submit" disabled={!note.trim()}>保存反馈</button>
      </div>
    </form>}
  </>;
}
