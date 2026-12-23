import { useState, useEffect } from 'react';
import {
  DEFAULT_BROADCAST_PRESETS,
  formatDepartmentLabel,
  type DashboardTeam,
} from './types';
import { IconRadio, IconGlobe, IconSend, IconClock, IconLightbulb } from './icons';
import { teacherEventBus, type SentAnnouncement } from './eventBus';

interface Props {
  teams: DashboardTeam[];
  onBroadcast: (text: string, teamId: string | null) => Promise<void>;
}

export function TeacherCommsView({ teams, onBroadcast }: Props) {
  const [text, setText] = useState('');
  const [targetTeam, setTargetTeam] = useState<string>('all');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [history, setHistory] = useState<SentAnnouncement[]>(() =>
    teacherEventBus.getAnnouncements(),
  );

  useEffect(() => {
    const unsubscribe = teacherEventBus.subscribe(() => {
      setHistory(teacherEventBus.getAnnouncements());
    });
    return unsubscribe;
  }, []);

  // Reset selected team if it disappeared after a room or problem switch
  useEffect(() => {
    if (targetTeam !== 'all' && !teams.some((t) => t.teamId === targetTeam)) {
      setTargetTeam('all');
    }
  }, [teams, targetTeam]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || isSubmitting) return;

    const selected = teams.find((t) => t.teamId === targetTeam);
    const targetLabel =
      targetTeam === 'all'
        ? 'All Workstations'
        : formatDepartmentLabel(selected?.departmentCode);
    const recipientTeamId = targetTeam === 'all' ? null : targetTeam;

    setIsSubmitting(true);
    try {
      await onBroadcast(text.trim(), recipientTeamId);
      teacherEventBus.addAnnouncement(text.trim(), targetLabel);
      setText('');
    } catch {
      // Handled by parent toast
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="tc-roster-view" role="region" aria-label="Communications Console">
      <div className="tc-comms-grid">
        {/* Left: Compose Broadcast */}
        <div className="tc-comms-card">
          <h3 className="tc-comms-card-title">
            <span className="tc-modal-title-icon">
              <IconRadio size={15} color="var(--tc-cyan)" />
            </span>
            <span>Dispatch Announcement</span>
          </h3>

          <form
            onSubmit={handleSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: '16px', flex: 1 }}
          >
            {/* Target Selector */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label className="tc-section-micro-label">Target Recipients</label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`tc-filter-pill ${
                    targetTeam === 'all' ? 'tc-filter-pill--active' : ''
                  }`}
                  onClick={() => setTargetTeam('all')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <IconGlobe size={13} />
                  <span>All Workstations</span>
                </button>
                {teams.map((t) => (
                  <button
                    key={t.teamId}
                    type="button"
                    className={`tc-filter-pill ${
                      targetTeam === t.teamId ? 'tc-filter-pill--active' : ''
                    }`}
                    onClick={() => setTargetTeam(t.teamId)}
                  >
                    {formatDepartmentLabel(t.departmentCode)}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Templates */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <label className="tc-section-micro-label">Quick Directive Templates</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {DEFAULT_BROADCAST_PRESETS.map((preset, idx) => {
                  const tag =
                    preset.startsWith('[') && preset.includes(']')
                      ? preset.slice(1, preset.indexOf(']'))
                      : `Preset ${idx + 1}`;
                  return (
                    <button
                      key={idx}
                      type="button"
                      className="tc-btn"
                      style={{ fontSize: '11.5px', padding: '5px 10px' }}
                      onClick={() => setText(preset)}
                      title={preset}
                    >
                      <IconLightbulb size={12} color="var(--tc-amber)" />
                      <span>{tag}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Textarea */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
              <label className="tc-section-micro-label" htmlFor="tc-broadcast-textarea">
                Message Body
              </label>
              <textarea
                id="tc-broadcast-textarea"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type an announcement to display across targeted student screens…"
                className="tc-textarea"
                style={{ flex: 1, minHeight: '130px' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="submit"
                className="tc-btn tc-btn--primary"
                disabled={!text.trim() || isSubmitting}
                style={{ padding: '8px 20px', fontSize: '13px' }}
              >
                <IconSend size={14} />
                <span>
                  {isSubmitting
                    ? 'Transmitting…'
                    : targetTeam === 'all'
                    ? 'Transmit to All'
                    : 'Transmit to Sector'}
                </span>
              </button>
            </div>
          </form>
        </div>

        {/* Right: Dispatch History */}
        <div className="tc-comms-card" style={{ overflow: 'hidden' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid var(--tc-border-subtle)',
              paddingBottom: '12px',
            }}
          >
            <span
              style={{
                fontSize: '13px',
                fontWeight: 700,
                color: 'var(--tc-navy)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <IconClock size={15} color="var(--tc-cyan)" />
              <span>Transmission Log</span>
            </span>
            <span
              style={{
                fontSize: '11px',
                fontFamily: 'var(--tc-font-mono)',
                color: 'var(--tc-text-muted)',
              }}
            >
              {history.length} Sent
            </span>
          </div>

          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            {history.map((msg) => (
              <div key={msg.id} className="tc-log-item">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span className="tc-chip tc-chip--backend">{msg.target}</span>
                  <span
                    style={{
                      fontSize: '10.5px',
                      fontFamily: 'var(--tc-font-mono)',
                      color: 'var(--tc-text-muted)',
                    }}
                  >
                    {msg.time}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--tc-text-secondary)', lineHeight: '1.45' }}>
                  {msg.text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
