import { useRef, useEffect, useState } from 'react';
import type { TeacherSessionListItem } from './types';
import { IconRefresh, IconLayers } from './icons';

interface Props {
  isOpen: boolean;
  token: string;
  currentSessionId: string;
  onClose: () => void;
  onSwitchSession: (newSessionId: string) => void;
  onOpenNewProblemRoom: () => void;
}

export function TeacherSessionSwitcherModal({
  isOpen,
  token,
  currentSessionId,
  onClose,
  onSwitchSession,
  onOpenNewProblemRoom,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [inputVal, setInputVal] = useState(currentSessionId);
  const [sessions, setSessions] = useState<TeacherSessionListItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setInputVal(currentSessionId);
  }, [currentSessionId, isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !token) return;
    let cancelled = false;
    setLoading(true);
    fetch('/api/teacher/sessions', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : { sessions: [] }))
      .then((json) => {
        if (!cancelled) setSessions(json.sessions || []);
      })
      .catch(() => {
        if (!cancelled) setSessions([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, token]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputVal.trim()) return;
    onSwitchSession(inputVal.trim().toUpperCase());
    onClose();
  };

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      className="tc-modal"
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="switch-session-title"
      style={{ maxWidth: '540px' }}
    >
      <div className="tc-modal-header">
        <h3 id="switch-session-title" className="tc-modal-title">
          <IconRefresh size={18} color="var(--tc-cyan)" />
          <span>Classroom Sessions</span>
        </h3>
        <button
          type="button"
          className="tc-modal-close-btn"
          onClick={onClose}
          aria-label="Close dialog"
        >
          ✕
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="tc-section-micro-label" htmlFor="tc-session-code-input">
            Connect by Join Code / Session ID
          </label>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              id="tc-session-code-input"
              type="text"
              className="tc-room-code-input"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value.toUpperCase())}
              placeholder="DEMO01"
              autoFocus
            />
            <button type="submit" className="tc-btn tc-btn--primary" style={{ flexShrink: 0 }}>
              Connect
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="tc-section-micro-label">Your Rooms</label>
            <button
              type="button"
              className="tc-btn-subtle"
              style={{ fontSize: '11px', padding: '2px 8px' }}
              onClick={() => {
                onClose();
                onOpenNewProblemRoom();
              }}
            >
              <IconLayers size={11} />
              <span>+ New Problem Room</span>
            </button>
          </div>

          <div className="tc-modal-scroll-list" style={{ maxHeight: '260px' }}>
            {loading ? (
              <div className="tc-problem-loading">Loading sessions…</div>
            ) : sessions.length === 0 ? (
              <div className="tc-problem-loading">No sessions found yet.</div>
            ) : (
              sessions.map((s) => {
                const isCurrent =
                  s.joinCode.toUpperCase() === currentSessionId.toUpperCase() ||
                  s.id === currentSessionId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`tc-session-list-row ${
                      isCurrent ? 'tc-session-list-row--active' : ''
                    }`}
                    onClick={() => {
                      onSwitchSession(s.joinCode);
                      onClose();
                    }}
                  >
                    <div style={{ minWidth: 0, textAlign: 'left' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <code className="tc-session-row-code">{s.joinCode}</code>
                        <span className={`tc-chip tc-chip--${s.department}`}>
                          {s.department.toUpperCase()}
                        </span>
                        <span className="tc-session-row-status">{s.status.toUpperCase()}</span>
                      </div>
                      <div className="tc-session-row-title">{s.problemTitle}</div>
                      <div className="tc-session-row-meta">
                        {s.className} · {s.teamCount} team{s.teamCount === 1 ? '' : 's'}
                      </div>
                    </div>
                    <span className="tc-session-row-action">
                      {isCurrent ? 'Active' : 'Open →'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="tc-modal-actions" style={{ marginTop: '4px' }}>
          <button type="button" className="tc-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </form>
    </dialog>
  );
}
