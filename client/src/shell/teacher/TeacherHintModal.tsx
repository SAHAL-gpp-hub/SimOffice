import { useRef, useEffect, useState } from 'react';
import {
  DEFAULT_HINT_PRESETS,
  formatDepartmentLabel,
  type DashboardTeam,
  type ProblemSummary,
} from './types';
import { IconLightbulb, IconSend } from './icons';
import { teacherEventBus } from './eventBus';

interface Props {
  isOpen: boolean;
  teams: DashboardTeam[];
  problem?: ProblemSummary;
  selectedTeamId: string | null;
  contextLabel?: string | null;
  onClose: () => void;
  onSendHint: (teamId: string, message: string) => Promise<void>;
}

export function TeacherHintModal({
  isOpen,
  teams,
  problem,
  selectedTeamId,
  contextLabel,
  onClose,
  onSendHint,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [activeTeamId, setActiveTeamId] = useState<string>(selectedTeamId || '');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (selectedTeamId) {
      setActiveTeamId(selectedTeamId);
    } else if (teams.length > 0 && !activeTeamId) {
      setActiveTeamId(teams[0].teamId);
    }
  }, [selectedTeamId, teams]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeamId || !message.trim() || isSubmitting) return;

    const targetTeam = teams.find((t) => t.teamId === activeTeamId);
    const targetDept = formatDepartmentLabel(targetTeam?.departmentCode);

    setIsSubmitting(true);
    try {
      await onSendHint(activeTeamId, message.trim());
      teacherEventBus.recordHintSent(targetDept, 'Direct Guidance', message.trim());
      setMessage('');
      onClose();
    } catch {
      // Handled by caller
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const targetTeam = teams.find((t) => t.teamId === activeTeamId);
  const activeProblem = targetTeam?.problem || problem;
  const onlineCount = (targetTeam?.roster || []).filter((r) => r.connected).length;

  const presets =
    activeProblem?.clues && activeProblem.clues.length > 0
      ? activeProblem.clues.map((c) => ({
          id: `clue-${c.level}`,
          label: `Clue ${c.level}: ${c.title}`,
          text: c.text,
        }))
      : DEFAULT_HINT_PRESETS.map((p) => ({
          id: p.id,
          label: p.label,
          text: p.text,
        }));

  return (
    <dialog
      ref={dialogRef}
      className="tc-modal"
      onClick={(e) => {
        if (e.target === dialogRef.current && !isSubmitting) onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!isSubmitting) onClose();
      }}
      aria-labelledby="hint-modal-title"
    >
      <div className="tc-modal-header">
        <h3 id="hint-modal-title" className="tc-modal-title">
          <div
            className="tc-modal-title-icon"
            style={{
              background: 'var(--tc-amber-tint)',
              borderColor: 'var(--tc-amber-border)',
              color: 'var(--tc-amber)',
            }}
          >
            <IconLightbulb size={16} />
          </div>
          <div>
            <span>Dispatch Team Guidance</span>
            {contextLabel && (
              <div className="tc-modal-subtitle">
                Triggered from {contextLabel} · delivers to the entire sector
              </div>
            )}
          </div>
        </h3>
        <button
          type="button"
          className="tc-modal-close-btn"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label="Close dialog"
        >
          ✕
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <label className="tc-section-micro-label">Target Incident Squad</label>
          {targetTeam && (
            <span
              style={{
                fontSize: '11px',
                color:
                  targetTeam.outcomeState === 'resolved'
                    ? 'var(--tc-mint)'
                    : 'var(--tc-amber)',
                fontWeight: 700,
                fontFamily: 'var(--tc-font-mono)',
              }}
            >
              ● {targetTeam.outcomeState === 'resolved' ? 'RESOLVED' : 'IN PROGRESS'} ({onlineCount} online)
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {teams.map((t) => {
            const isSelected = t.teamId === activeTeamId;
            const isResolved = t.outcomeState === 'resolved';
            return (
              <button
                key={t.teamId}
                type="button"
                className={`tc-filter-pill ${
                  isSelected ? 'tc-filter-pill--active' : ''
                }`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 14px',
                }}
                onClick={() => setActiveTeamId(t.teamId)}
              >
                <span
                  className="tc-pulse-beacon"
                  style={{
                    background: isSelected
                      ? isResolved ? '#34d399' : '#fbbf24'
                      : isResolved ? 'var(--tc-mint)' : 'var(--tc-amber)',
                  }}
                />
                <span>{formatDepartmentLabel(t.departmentCode)}</span>
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label className="tc-section-micro-label">
            {activeProblem ? `${activeProblem.title} Clues` : 'Quick Clue Presets'}
          </label>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="tc-btn tc-btn--hint"
                onClick={() => setMessage(preset.text)}
                title={preset.text}
                style={{ fontSize: '11px', padding: '4px 10px' }}
              >
                <span style={{ fontWeight: 800 }}>+</span>
                <span>{preset.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <label className="tc-section-micro-label" htmlFor="tc-hint-textarea">
              Guidance Message
            </label>
            <span
              style={{
                fontSize: '11px',
                fontFamily: 'var(--tc-font-mono)',
                color: message.length > 200 ? 'var(--tc-amber)' : 'var(--tc-text-muted)',
              }}
            >
              {message.length} chars
            </span>
          </div>
          <textarea
            id="tc-hint-textarea"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Type specific clues, file locations, or diagnostic instructions for this team…"
            rows={3}
            required
            autoFocus
            className="tc-textarea"
          />
        </div>

        <div className="tc-hint-preview">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span
              className="tc-pulse-beacon"
              style={{
                background: 'var(--tc-amber)',
                boxShadow: 'var(--tc-amber-glow)',
              }}
            />
            <span
              style={{
                color: 'var(--tc-amber)',
                fontWeight: 800,
                fontSize: '10.5px',
                letterSpacing: '0.8px',
                textTransform: 'uppercase',
              }}
            >
              Student HUD Preview
            </span>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--tc-navy)', lineHeight: '1.45' }}>
            {message.trim() || 'Type a message above or pick a clue preset to preview…'}
          </div>
        </div>

        <div className="tc-modal-actions">
          <button
            type="button"
            className="tc-btn"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="tc-btn tc-btn--primary"
            disabled={isSubmitting || !message.trim()}
          >
            <IconSend size={13} />
            <span>{isSubmitting ? 'Transmitting…' : 'Transmit Guidance'}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
