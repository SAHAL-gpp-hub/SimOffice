import { useState, useEffect } from 'react';
import {
  IconShield,
  IconMatrix,
  IconUsers,
  IconRadio,
  IconAward,
  IconClock,
  IconRefresh,
  IconExit,
  IconCopy,
  IconCheck,
  IconLayers,
  IconZap,
} from './icons';

export type TeacherNavTab = 'matrix' | 'roster' | 'broadcast' | 'debrief';

interface Props {
  sessionId: string;
  joinCode?: string;
  sessionStatus?: string;
  startedAt?: string | null;
  timeLimitMinutes?: number;
  activeTab: TeacherNavTab;
  onSelectTab: (tab: TeacherNavTab) => void;
  isManualRefreshing: boolean;
  totalStudents: number;
  onRefresh: () => void;
  onOpenSwitchSession: () => void;
  onOpenProblemModal: () => void;
  onStartSession?: () => void;
  onCopyResult?: (ok: boolean) => void;
  onExit: () => void;
}

export function TeacherHeader({
  sessionId,
  joinCode,
  sessionStatus = 'active',
  startedAt,
  timeLimitMinutes,
  activeTab,
  onSelectTab,
  isManualRefreshing,
  totalStudents,
  onRefresh,
  onOpenSwitchSession,
  onOpenProblemModal,
  onStartSession,
  onCopyResult,
  onExit,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const displayCode = joinCode || sessionId;
  const elapsedSeconds =
    startedAt && sessionStatus !== 'created'
      ? Math.max(0, Math.floor((nowMs - Date.parse(startedAt)) / 1000))
      : 0;

  const formatTimer = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleCopyCode = async () => {
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(displayCode);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = displayCode;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
    onCopyResult?.(ok);
  };

  const statusKey = (sessionStatus || 'active').toLowerCase();
  const statusClass =
    statusKey === 'active'
      ? 'tc-status-pill--active'
      : statusKey === 'created' || statusKey === 'provisioning'
      ? 'tc-status-pill--created'
      : 'tc-status-pill--ended';

  return (
    <header className="tc-navbar" role="banner">
      {/* Left: Brand Identity & Active Session Pill */}
      <div className="tc-nav-brand">
        <div className="tc-brand-badge" aria-hidden="true">
          <IconShield size={15} strokeWidth={2.2} />
        </div>
        <div className="tc-brand-main">
          <span>SimOffice</span>
          <span className="tc-instructor-tag">Staff</span>
        </div>

        <div className="tc-session-tag" title={`Lab Join Code for students: ${displayCode}`}>
          <span className="tc-session-tag-label">ROOM</span>
          <code>{displayCode}</code>
          <button
            type="button"
            className="tc-copy-icon-btn"
            onClick={handleCopyCode}
            aria-label="Copy session join code"
            title="Copy join code to clipboard"
          >
            {copied ? (
              <IconCheck size={12} color="#34d399" />
            ) : (
              <IconCopy size={12} />
            )}
          </button>
        </div>
      </div>

      {/* Center: Segmented Navigation Switcher */}
      <nav className="tc-nav-tabs" role="tablist" aria-label="Console navigation">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'matrix'}
          className={`tc-nav-tab ${activeTab === 'matrix' ? 'tc-nav-tab--active' : ''}`}
          onClick={() => onSelectTab('matrix')}
        >
          <IconMatrix size={13} />
          <span>Active Lab</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'roster'}
          className={`tc-nav-tab ${activeTab === 'roster' ? 'tc-nav-tab--active' : ''}`}
          onClick={() => onSelectTab('roster')}
        >
          <IconUsers size={13} />
          <span>Roster ({totalStudents})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'broadcast'}
          className={`tc-nav-tab ${activeTab === 'broadcast' ? 'tc-nav-tab--active' : ''}`}
          onClick={() => onSelectTab('broadcast')}
        >
          <IconRadio size={13} />
          <span>Comms</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'debrief'}
          className={`tc-nav-tab ${activeTab === 'debrief' ? 'tc-nav-tab--active' : ''}`}
          onClick={() => onSelectTab('debrief')}
        >
          <IconAward size={13} />
          <span>Debrief</span>
        </button>
      </nav>

      {/* Right: Timer, Status & Session Actions */}
      <div className="tc-nav-right">
        <div
          className="tc-clock-chip"
          title={timeLimitMinutes ? `Elapsed time (${timeLimitMinutes}m limit)` : 'Active session runtime'}
        >
          <IconClock size={12} />
          <span>{formatTimer(elapsedSeconds)}</span>
        </div>

        <div className={`tc-status-pill ${statusClass}`}>
          <span className="tc-pulse-beacon" />
          <span>{statusKey.toUpperCase()}</span>
        </div>

        {statusKey === 'created' && onStartSession && (
          <button
            type="button"
            className="tc-btn tc-btn--primary tc-nav-action-btn"
            onClick={onStartSession}
            title="Start this lab session for students"
          >
            <IconZap size={12} />
            <span>Start Lab</span>
          </button>
        )}

        <button
          type="button"
          className="tc-btn tc-btn--primary tc-nav-action-btn"
          onClick={onOpenProblemModal}
          title="Choose a new incident problem or launch a new room"
        >
          <IconLayers size={12} />
          <span>Choose Problem</span>
        </button>

        <button
          type="button"
          className="tc-btn tc-nav-action-btn"
          onClick={onOpenSwitchSession}
          title="Switch room code or load another session"
        >
          <span>Rooms</span>
        </button>

        <button
          type="button"
          className="tc-btn tc-nav-icon-btn"
          onClick={onRefresh}
          disabled={isManualRefreshing}
          aria-label="Refresh telemetry data"
          title="Force telemetry refresh"
        >
          <IconRefresh size={13} className={isManualRefreshing ? 'tc-spin' : ''} />
        </button>

        <button
          type="button"
          className="tc-btn tc-nav-action-btn"
          onClick={onExit}
          title="Exit to main menu"
        >
          <IconExit size={12} />
          <span>Exit</span>
        </button>
      </div>
    </header>
  );
}
