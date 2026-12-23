import React, { useState, useEffect } from 'react';
import {
  formatDepartmentLabel,
  type DashboardTeam,
  type ProblemSummary,
} from './types';
import {
  IconRadio,
  IconLightbulb,
  IconSend,
  IconFlag,
  IconShield,
  IconKey,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconUsers,
  IconAward,
  IconAlertCircle,
  IconLayers,
} from './icons';
import { teacherEventBus, type TimelineEvent } from './eventBus';

interface Props {
  teams: DashboardTeam[];
  problem?: ProblemSummary;
  onBroadcast: (text: string, teamId?: string | null) => Promise<void>;
  onSendHint: (teamId: string, message: string) => Promise<void>;
  onOpenEndSession: () => void;
  onOpenProblemModal?: () => void;
}

export function TeacherSidebar({
  teams,
  problem,
  onBroadcast,
  onSendHint,
  onOpenEndSession,
  onOpenProblemModal,
}: Props) {
  const [activeSidebarTab, setActiveSidebarTab] = useState<'feed' | 'guide'>('feed');
  const [broadcastText, setBroadcastText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [showSolutionDiff, setShowSolutionDiff] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [dispatchedClue, setDispatchedClue] = useState<number | null>(null);
  const [events, setEvents] = useState<TimelineEvent[]>(() => teacherEventBus.getEvents());

  useEffect(() => {
    const unsubscribe = teacherEventBus.subscribe(() => {
      setEvents(teacherEventBus.getEvents());
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (teams.length === 0) {
      setSelectedTeamId('');
    } else if (!selectedTeamId || !teams.some((t) => t.teamId === selectedTeamId)) {
      setSelectedTeamId(teams[0].teamId);
    }
  }, [teams, selectedTeamId]);

  const targetTeam = teams.find((t) => t.teamId === selectedTeamId) || teams[0];
  const deptDisplayName = targetTeam
    ? formatDepartmentLabel(targetTeam.departmentCode)
    : 'Classroom Teams';

  const guideProblem = targetTeam?.problem || problem;
  const clues = guideProblem?.clues || [];
  const diffLines = guideProblem?.solutionDiff || [];
  const diagCheck = guideProblem?.checks.find((c) => c.checkType === 'diagnostic');
  const fullCheck = guideProblem?.checks.find((c) => c.checkType === 'full_fix');

  const handlePushClue = async (level: number, title: string, text: string) => {
    if (!targetTeam) return;
    try {
      await onSendHint(targetTeam.teamId, text);
      teacherEventBus.recordHintSent(deptDisplayName, title, text);
      setDispatchedClue(level);
      setTimeout(() => setDispatchedClue(null), 2500);
    } catch {
      // Toast shown by parent
    }
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastText.trim() || isSending) return;

    const msg = broadcastText.trim();
    setIsSending(true);
    try {
      await onBroadcast(msg, null);
      teacherEventBus.addAnnouncement(msg, 'All Workstations');
      setBroadcastText('');
    } catch {
      // Toast shown by parent
    } finally {
      setIsSending(false);
    }
  };

  const getEventIcon = (type: TimelineEvent['type']) => {
    switch (type) {
      case 'check':
        return <IconCheck size={14} color="var(--tc-mint)" />;
      case 'hint':
        return <IconLightbulb size={14} color="var(--tc-amber)" />;
      case 'broadcast':
        return <IconRadio size={14} color="var(--tc-cyan)" />;
      case 'seated':
      case 'join':
        return <IconUsers size={14} color="var(--tc-purple)" />;
      case 'resolved':
        return <IconAward size={14} color="var(--tc-mint)" />;
      case 'error':
        return <IconAlertCircle size={14} color="var(--tc-rose)" />;
      default:
        return <IconClock size={14} color="var(--tc-cyan)" />;
    }
  };

  return (
    <aside className="tc-sidebar-card" aria-label="Activity Feed and Incident Guide">
      {/* 1. Sidebar Segmented Tabs */}
      <div className="tc-sidebar-tabs">
        <button
          type="button"
          className={`tc-sidebar-tab ${activeSidebarTab === 'feed' ? 'tc-sidebar-tab--active' : ''}`}
          onClick={() => setActiveSidebarTab('feed')}
        >
          <IconRadio size={13} />
          <span>Activity</span>
        </button>

        <button
          type="button"
          className={`tc-sidebar-tab ${activeSidebarTab === 'guide' ? 'tc-sidebar-tab--active' : ''}`}
          onClick={() => setActiveSidebarTab('guide')}
        >
          <IconLightbulb size={13} />
          <span>Guide</span>
        </button>
      </div>

      {/* 2. Tab Content */}
      {activeSidebarTab === 'feed' ? (
        <>
          <div className="tc-timeline" role="log" aria-live="polite">
            {events.map((evt) => (
              <div key={evt.id} className="tc-timeline-item">
                <div className="tc-timeline-icon">{getEventIcon(evt.type)}</div>
                <div className="tc-timeline-content">
                  <div className="tc-timeline-header">
                    <span className="tc-timeline-title">{evt.title}</span>
                    <span className="tc-timeline-time">{evt.time}</span>
                  </div>
                  <p className="tc-timeline-desc">{evt.desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Quick Broadcast Bar */}
          <div className="tc-broadcast-bar">
            <form onSubmit={handleBroadcastSubmit} className="tc-broadcast-form">
              <input
                type="text"
                className="tc-broadcast-input"
                placeholder="Broadcast to all students…"
                value={broadcastText}
                onChange={(e) => setBroadcastText(e.target.value)}
                disabled={isSending}
              />
              <button
                type="submit"
                className="tc-btn tc-btn--primary"
                disabled={!broadcastText.trim() || isSending}
                style={{ padding: '6px 12px', flexShrink: 0 }}
                title="Send system-wide broadcast"
              >
                <IconSend size={13} />
                <span>{isSending ? '…' : 'Send'}</span>
              </button>
            </form>
          </div>
        </>
      ) : (
        <div className="tc-guide-body">
          {/* Scenario Overview */}
          <div className="tc-guide-scenario-box">
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
              <h4 className="tc-guide-title" style={{ margin: 0 }}>
                {guideProblem?.title || 'Incident Guide'}
              </h4>
              {onOpenProblemModal && (
                <button
                  type="button"
                  className="tc-btn-subtle"
                  style={{ padding: '2px 7px', fontSize: '10.5px', flexShrink: 0 }}
                  onClick={onOpenProblemModal}
                >
                  <IconLayers size={11} />
                  <span>Switch</span>
                </button>
              )}
            </div>
            <p className="tc-guide-desc">
              {guideProblem?.briefing || 'Select a problem to view briefing and solution details.'}
            </p>
            <div className="tc-guide-meta-grid">
              <div className="tc-guide-meta-item" title={guideProblem?.serviceLabel}>
                <span>Service</span>
                <strong>{guideProblem?.serviceLabel || '—'}</strong>
              </div>
              <div className="tc-guide-meta-item" title={guideProblem?.targetFile}>
                <span>Target File</span>
                <strong>{guideProblem?.targetFile || '—'}</strong>
              </div>
              <div className="tc-guide-meta-item" title={diagCheck?.checkKey}>
                <span>Diagnostic</span>
                <strong>{diagCheck?.checkKey || '—'}</strong>
              </div>
              <div className="tc-guide-meta-item" title={fullCheck?.checkKey}>
                <span>Full Fix</span>
                <strong>{fullCheck?.checkKey || '—'}</strong>
              </div>
            </div>
          </div>

          {/* Target Team Picker for Clue Push */}
          {teams.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label className="tc-section-micro-label" htmlFor="tc-guide-team-select">
                Push Clues To Team
              </label>
              <select
                id="tc-guide-team-select"
                value={targetTeam?.teamId || ''}
                onChange={(e) => setSelectedTeamId(e.target.value)}
                className="tc-select"
                style={{ width: '100%' }}
              >
                {teams.map((t) => (
                  <option key={t.teamId} value={t.teamId}>
                    {formatDepartmentLabel(t.departmentCode)} (#{t.teamId.slice(0, 6)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Progressive Clues */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <span className="tc-section-micro-label">Progressive Clues</span>
            {clues.map((clue) => {
              const isDispatched = dispatchedClue === clue.level;
              return (
                <div key={clue.level} className="tc-clue-card">
                  <div className="tc-clue-card-header">
                    <span className="tc-clue-badge">{clue.badge}</span>
                    <button
                      type="button"
                      className="tc-btn tc-btn--hint"
                      style={{ padding: '2px 8px', fontSize: '10.5px' }}
                      onClick={() => handlePushClue(clue.level, clue.title, clue.text)}
                      disabled={isDispatched || !targetTeam}
                    >
                      {isDispatched ? (
                        <>
                          <IconCheck size={10} strokeWidth={2.5} />
                          <span>Sent</span>
                        </>
                      ) : (
                        <span>Push Clue</span>
                      )}
                    </button>
                  </div>
                  <span className="tc-clue-title">{clue.title}</span>
                  <p className="tc-clue-body">{clue.text}</p>
                </div>
              );
            })}
          </div>

          {/* Reference Solution Diff (accessible button) */}
          {diffLines.length > 0 && (
            <div style={{ borderTop: '1px solid var(--tc-border)', paddingTop: '12px' }}>
              <button
                type="button"
                className="tc-diff-toggle-btn"
                onClick={() => setShowSolutionDiff(!showSolutionDiff)}
                aria-expanded={showSolutionDiff}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <IconKey size={14} color="var(--tc-purple)" />
                  <span>Reference Solution Diff</span>
                </span>
                <span style={{ fontSize: '11.5px', color: 'var(--tc-cyan)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <span>{showSolutionDiff ? 'Hide' : 'View Diff'}</span>
                  {showSolutionDiff ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
                </span>
              </button>

              {showSolutionDiff && (
                <pre className="tc-code-diff" style={{ marginTop: '8px' }}>
                  <code>
                    {diffLines.map((line, i) => {
                      const cls = line.startsWith('+')
                        ? 'tc-diff-add'
                        : line.startsWith('-')
                        ? 'tc-diff-del'
                        : 'tc-diff-ctx';
                      return (
                        <span key={i} className={cls}>
                          {line || ' '}
                        </span>
                      );
                    })}
                  </code>
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. Conclude Lab Box */}
      <div className="tc-end-lab-box">
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--tc-text-secondary)', fontWeight: 600 }}>
          <IconShield size={13} color="var(--tc-rose)" style={{ flexShrink: 0 }} />
          <span>Non-punitive policy: partial progress is preserved.</span>
        </div>
        <button
          type="button"
          className="tc-btn tc-btn--danger"
          onClick={onOpenEndSession}
          style={{ width: '100%', padding: '8px 14px', justifyContent: 'center' }}
        >
          <IconFlag size={13} />
          <span>Conclude Lab & Debrief</span>
        </button>
      </div>
    </aside>
  );
}
