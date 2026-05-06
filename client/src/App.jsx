import { useState, useRef, useEffect, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

function ImagePreview({ images, onRemove }) {
  if (!images.length) return null;
  return (
    <div className="image-previews">
      {images.map((img, i) => (
        <div key={i} className="image-preview-item">
          <img src={img.url} alt={`upload ${i + 1}`} />
          <button className="remove-image" onClick={() => onRemove(i)} aria-label="Remove image">×</button>
        </div>
      ))}
    </div>
  );
}

function Message({ msg }) {
  const isUser = msg.role === 'user';
  return (
    <div className={`message-row ${isUser ? 'user-row' : 'assistant-row'}`}>
      {!isUser && (
        <div className="avatar assistant-avatar"><span>B</span></div>
      )}
      <div className={`message-bubble ${isUser ? 'user-bubble' : 'assistant-bubble'}`}>
        {msg.images && msg.images.length > 0 && (
          <div className="message-images">
            {msg.images.map((url, i) => (
              <img key={i} src={url} alt={`attachment ${i + 1}`} className="message-image" />
            ))}
          </div>
        )}
        {isUser ? (
          <p>{msg.content}</p>
        ) : (
          <div className="markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
            {msg.streaming && <span className="cursor">▋</span>}
          </div>
        )}
      </div>
      {isUser && (
        <div className="avatar user-avatar"><span>You</span></div>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="empty-state">
      <div className="empty-icon">📚</div>
      <h2>Homework Solver</h2>
      <p>Paste your assignment, upload a photo of your worksheet, or describe what you need help with.</p>
      <div className="tips">
        <div className="tip">
          <span className="tip-icon">📷</span>
          <span>Upload a photo of your worksheet or textbook page</span>
        </div>
        <div className="tip">
          <span className="tip-icon">✏️</span>
          <span>Paste the assignment text directly</span>
        </div>
        <div className="tip">
          <span className="tip-icon">💬</span>
          <span>Ask follow-up questions to improve your answer</span>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [pendingImages, setPendingImages] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const chatEndRef = useRef(null);
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 200) + 'px';
    }
  }, [input]);

  const addImages = useCallback((files) => {
    const valid = Array.from(files).filter((f) => ACCEPTED_IMAGE_TYPES.includes(f.type));
    if (!valid.length) return;
    const newImages = valid.map((f) => ({ file: f, url: URL.createObjectURL(f) }));
    setPendingImages((prev) => [...prev, ...newImages].slice(0, 5));
  }, []);

  const removeImage = useCallback((index) => {
    setPendingImages((prev) => {
      URL.revokeObjectURL(prev[index].url);
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const handlePaste = useCallback((e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageItems = Array.from(items).filter(
      (item) => item.kind === 'file' && ACCEPTED_IMAGE_TYPES.includes(item.type)
    );
    if (imageItems.length > 0) {
      e.preventDefault();
      addImages(imageItems.map((item) => item.getAsFile()));
    }
  }, [addImages]);

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    setIsDragging(false);
    addImages(e.dataTransfer.files);
  }, [addImages]);

  const buildHistory = (currentMessages) =>
    currentMessages
      .filter((m) => !m.streaming)
      .map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : '' }));

  const handleSend = async () => {
    if (isStreaming) return;
    if (!input.trim() && !pendingImages.length) return;

    const capturedImages = [...pendingImages];
    const userText = input.trim();
    const userImageUrls = capturedImages.map((img) => img.url);

    const userMsg = { role: 'user', content: userText, images: userImageUrls };

    setMessages((prev) => {
      const next = [...prev, userMsg];
      runStreaming(next, capturedImages, userText);
      return next;
    });
    setInput('');
    setPendingImages([]);
  };

  const runStreaming = async (currentMessages, capturedImages, userText) => {
    setIsStreaming(true);
    const assistantMsgId = Date.now();

    setMessages((prev) => [
      ...prev,
      { id: assistantMsgId, role: 'assistant', content: '', streaming: true },
    ]);

    try {
      const formData = new FormData();
      formData.append('message', userText);
      formData.append('history', JSON.stringify(buildHistory(currentMessages)));
      for (const img of capturedImages) {
        formData.append('images', img.file);
      }

      const response = await fetch('/api/chat', { method: 'POST', body: formData });
      if (!response.ok) throw new Error(`Server error: ${response.status}`);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const event = JSON.parse(line.slice(6));
            if (event.type === 'delta') {
              fullText += event.text;
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantMsgId ? { ...m, content: fullText } : m))
              );
            } else if (event.type === 'done') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: event.fullText, streaming: false } : m
                )
              );
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          } catch {}
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? { ...m, content: `Sorry, something went wrong: ${err.message}`, streaming: false }
            : m
        )
      );
    } finally {
      setIsStreaming(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="app">
      <header className="header">
        <div className="header-inner">
          <div className="logo">
            <span className="logo-icon">📚</span>
            <span className="logo-text">Homework Solver</span>
          </div>
          <span className="logo-sub">GPA Booster 1.0</span>
        </div>
      </header>

      <main className="chat-container">
        {messages.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="messages">
            {messages.map((msg, i) => (
              <Message key={msg.id || i} msg={msg} />
            ))}
            <div ref={chatEndRef} />
          </div>
        )}
      </main>

      <footer
        className={`input-footer ${isDragging ? 'dragging' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragging && (
          <div className="drag-overlay"><span>Drop images here</span></div>
        )}
        <div className="input-container">
          <ImagePreview images={pendingImages} onRemove={removeImage} />
          <div className="input-row">
            <button
              className="attach-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Upload images"
              disabled={isStreaming}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <polyline points="21 15 16 10 5 21" />
              </svg>
            </button>
            <textarea
              ref={textareaRef}
              className="chat-input"
              placeholder="Paste your assignment, ask a question, or describe what you need help with…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              rows={1}
              disabled={isStreaming}
            />
            <button
              className={`send-btn ${isStreaming ? 'loading' : ''}`}
              onClick={handleSend}
              disabled={isStreaming || (!input.trim() && !pendingImages.length)}
              title="Send"
            >
              {isStreaming ? (
                <div className="spinner" />
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="22" y1="2" x2="11" y2="13" />
                  <polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              )}
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => addImages(e.target.files)}
          />
          <p className="input-hint">Enter to send · Shift+Enter for new line · Paste or drag images</p>
        </div>
      </footer>
    </div>
  );
}
