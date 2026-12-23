import { useEffect, useState, useMemo, useRef } from 'react';
import { useShellStore } from './store';
import { loginTeacher } from '../api/auth';
import './teacher.css';

import {
  formatDepartmentLabel,
  type DashboardData,
  type TeamFilterMode,
} from './teacher/types';
import { TeacherHeader, type TeacherNavTab } from './teacher/TeacherHeader';
import { TeacherStatsBar } from './teacher/TeacherStatsBar';
import { TeacherTeamCard } from './teacher/TeacherTeamCard';
import { TeacherSidebar } from './teacher/TeacherSidebar';
import { TeacherRosterView } from './teacher/TeacherRosterView';
import { TeacherCommsView } from './teacher/TeacherCommsView';
import { TeacherHintModal } from './teacher/TeacherHintModal';
import { TeacherEndSessionModal } from './teacher/TeacherEndSessionModal';
import { TeacherSessionSwitcherModal } from './teacher/TeacherSessionSwitcherModal';
import { TeacherProblemModal } from './teacher/TeacherProblemModal';
import { TeacherDebriefScreen } from './teacher/TeacherDebriefScreen';
import {
  IconCheck,
  IconAlertCircle,
  IconSearch,
  IconCpu,
} from './teacher/icons';
import { teacherEventBus } from './teacher/eventBus';

export function TeacherDashboard() {
  const { workstation, reset } = useShellStore();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const initialTab =
    (new URLSearchParams(window.location.search).get('tab') as TeacherNavTab) || 'matrix';
  const [activeTab, setActiveTab] = useState<TeacherNavTab>(initialTab);

  // Modals state
  const [hintTarget, setHintTarget] = useState<{ teamId: string; contextLabel?: string | null } | null>(null);
  const [showEndSessionModal, setShowEndSessionModal] = useState(false);
  const [showSessionSwitcher, setShowSessionSwitcher] = useState(false);
  const [showProblemModal, setShowProblemModal] = useState(false);

  // Search & Filter in Incident Matrix
  const [filterMode, setFilterMode] = useState<TeamFilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Simulated Sandbox mode
  const [isSimulatedDemo, setIsSimulatedDemo] = useState(
    new URLSearchParams(window.location.search).get('sim') === '1',
  );

  // Toast alert (anchored bottom-right so it never occludes header/KPI controls)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const initialSession =
    workstation.teamId && workstation.teamId !== '123' && workstation.teamId !== 'default-session'
      ? workstation.teamId
      : localStorage.getItem('teacherSessionId') || 'DEMO01';

  const [currentSessionId, setCurrentSessionId] = useState(initialSession);

  const [token, setToken] = useState(
    workstation.token || localStorage.getItem('teacherToken') || '',
  );
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const seenStudentsRef = useRef<Set<string>>(new Set());
  const seenResolvedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
  };

  const resetTrackingRefs = () => {
    seenStudentsRef.current.clear();
    seenResolvedRef.current.clear();
  };

  const autoLogin = async (): Promise<string | null> => {
    setIsAuthenticating(true);
    setError(null);
    try {
      const res = await loginTeacher('teacher@simoffice.edu', 'Password123!');
      setToken(res.token);
      localStorage.setItem('teacherToken', res.token);
      setError(null);
      return res.token;
    } catch (err: any) {
      setError('Could not auto-login teacher: ' + (err.message || 'Check credentials'));
      return null;
    } finally {
      setIsAuthenticating(false);
    }
  };

  const fetchDashboard = async (
    authToken = token,
    sid = currentSessionId,
    manual = false,
  ) => {
    let effectiveToken = authToken;
    if (!effectiveToken || effectiveToken === 'MOCK_TEACHER_TOKEN') {
      effectiveToken = (await autoLogin()) || '';
      if (!effectiveToken) return;
    }

    if (manual) setIsManualRefreshing(true);
    try {
      let res = await fetch(`/api/sessions/${sid}/dashboard`, {
        headers: { Authorization: `Bearer ${effectiveToken}` },
      });
      if (res.status === 401) {
        const fresh = await autoLogin();
        if (!fresh) return;
        effectiveToken = fresh;
        res = await fetch(`/api/sessions/${sid}/dashboard`, {
          headers: { Authorization: `Bearer ${fresh}` },
        });
      }
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Failed to load dashboard (${res.status}): ${errText}`);
      }
      const json: DashboardData = await res.json();
      setData(json);
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to load telemetry dashboard');
    } finally {
      if (manual) setIsManualRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDashboard(token, currentSessionId, false);
    const interval = setInterval(() => fetchDashboard(token, currentSessionId, false), 4000);
    return () => clearInterval(interval);
  }, [currentSessionId, token]);

  // Telemetry event syncing
  useEffect(() => {
    if (!data?.teams) return;
    data.teams.forEach((t) => {
      const deptName = formatDepartmentLabel(t.departmentCode);
      if (t.outcomeState === 'resolved' && !seenResolvedRef.current.has(t.teamId)) {
        seenResolvedRef.current.add(t.teamId);
        teacherEventBus.addEvent({
          type: 'resolved',
          title: `Milestone Verified · ${deptName}`,
          desc: `${deptName} solved the incident! All verification checks passed.`,
          badge: 'SOLVED',
        });
      }
      t.roster?.forEach((r) => {
        if (r.connected && !seenStudentsRef.current.has(r.rosterEntryId)) {
          seenStudentsRef.current.add(r.rosterEntryId);
          teacherEventBus.recordStudentPresence(
            r.displayName,
            deptName,
            r.seated ? 'seated' : 'joined',
            r.deskId,
          );
        }
      });
    });
  }, [data]);

  const handleSwitchSession = (newSid: string) => {
    const clean = newSid.trim().toUpperCase() || 'DEMO01';
    resetTrackingRefs();
    setCurrentSessionId(clean);
    setActiveTab('matrix');
    localStorage.setItem('teacherSessionId', clean);
    fetchDashboard(token, clean, true);
    showToast(`Switched to room ${clean}`, 'success');
  };

  const handleStartSession = async () => {
    try {
      const res = await fetch(`/api/sessions/${currentSessionId}/start`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(await res.text());
      showToast(`Starting room ${currentSessionId}…`, 'success');
      setTimeout(() => fetchDashboard(token, currentSessionId, true), 500);
    } catch (err: any) {
      showToast(`Could not start session: ${err.message}`, 'error');
    }
  };

  const handleAssignProblem = async (problemKey: string) => {
    const res = await fetch(`/api/sessions/${currentSessionId}/problem`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ problemKey }),
    });
    if (!res.ok) {
      const msg = await res.text();
      showToast(`Failed to assign problem: ${msg}`, 'error');
      throw new Error(msg);
    }
    const json = await res.json();
    resetTrackingRefs();
    teacherEventBus.addEvent({
      type: 'status',
      title: `Mission Switched · ${json.problem.title}`,
      desc: `Assigned ${json.problem.targetFile} to room ${json.joinCode || currentSessionId} and reset ${json.teamsReset} team sandbox(es).`,
      badge: 'MISSION',
    });
    showToast(`Assigned "${json.problem.title}" to ${json.joinCode || currentSessionId}`, 'success');
    await fetchDashboard(token, currentSessionId, true);
  };

  const handleLaunchNewRoom = async (opts: {
    problemKey: string;
    classId?: string;
    timeLimitMinutes: number;
  }) => {
    const res = await fetch('/api/teacher/sessions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(opts),
    });
    if (!res.ok) {
      const msg = await res.text();
      showToast(`Failed to launch room: ${msg}`, 'error');
      throw new Error(msg);
    }
    const json = await res.json();
    const joinCode = json.joinCode as string;
    resetTrackingRefs();
    setCurrentSessionId(joinCode);
    setActiveTab('matrix');
    localStorage.setItem('teacherSessionId', joinCode);
    teacherEventBus.addEvent({
      type: 'status',
      title: `New Room Launched · ${joinCode}`,
      desc: `${json.problem.title} (${json.problem.targetFile}) is live and ready for students.`,
      badge: 'NEW ROOM',
    });
    showToast(`Launched room ${joinCode} with "${json.problem.title}"`, 'success');
    await fetchDashboard(token, joinCode, true);
  };

  const handleSendHint = async (teamId: string, message: string) => {
    try {
      const res = await fetch(`/api/sessions/${currentSessionId}/teams/${teamId}/hint`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message }),
      });
      if (!res.ok) {
        throw new Error(await res.text());
      }
      showToast('Clue dispatched to sector', 'success');
    } catch (err: any) {
      showToast(`Failed to send clue: ${err.message}`, 'error');
      throw err;
    }
  };

  const handleBroadcast = async (text: string, teamId?: string | null) => {
    try {
      const res = await fetch(`/api/sessions/${currentSessionId}/announcements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text, teamId: teamId || null }),
      });
      if (!res.ok) {
        throw new Error(await res.text());
      }
      showToast(
        teamId ? 'Announcement sent to selected sector' : 'Announcement broadcast to all students',
        'success',
      );
    } catch (err: any) {
      showToast(`Broadcast failed: ${err.message}`, 'error');
      throw err;
    }
  };

  const handleEndSession = async () => {
    try {
      const res = await fetch(`/api/sessions/${currentSessionId}/end`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error(await res.text());
      }
      showToast('Session concluded. Compiling debrief analytics…', 'info');
      setActiveTab('debrief');
      await fetchDashboard(token, currentSessionId, true);
    } catch (err: any) {
      showToast(`Failed to conclude session: ${err.message}`, 'error');
      throw err;
    }
  };

  const rawTeams = data?.teams || [];
  const teams = useMemo(() => {
    if (rawTeams.length > 0) return rawTeams;
    if (isSimulatedDemo) {
      return [
        {
          teamId: 'sim-backend-01',
          departmentCode: 'backend',
          outcomeState: 'resolved' as const,
          fullFixChecksPassed: 1,
          fullFixChecksTotal: 1,
          diagnosticChecksPassed: 1,
          diagnosticChecksTotal: 1,
          firstPassAt: new Date().toISOString(),
          roster: [
            { rosterEntryId: 'r1', displayName: 'Maya Lin', connected: true, seated: true, deskId: 'desk-1' },
            { rosterEntryId: 'r2', displayName: 'Alex Rivera', connected: true, seated: true, deskId: 'desk-2' },
            { rosterEntryId: 'r3', displayName: 'Chen Wei', connected: true, seated: true, deskId: 'desk-3' },
            { rosterEntryId: 'r4', displayName: 'Sarah Connor', connected: true, seated: true, deskId: 'desk-4' },
          ],
        },
      ];
    }
    return [];
  }, [rawTeams, isSimulatedDemo]);

  const filteredTeams = useMemo(() => {
    return teams.filter((team) => {
      if (filterMode === 'resolved' && team.outcomeState !== 'resolved') return false;
      if (filterMode === 'in_progress' && team.outcomeState === 'resolved') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const deptMatch = (team.departmentCode || team.teamId || '').toLowerCase().includes(q);
        const studentMatch = team.roster?.some((r) => r.displayName.toLowerCase().includes(q));
        return deptMatch || studentMatch;
      }
      return true;
    });
  }, [teams, filterMode, searchQuery]);

  const totalStudents = useMemo(
    () => teams.reduce((acc, t) => acc + (t.roster?.length || 0), 0),
    [teams],
  );

  const isDebriefState =
    data?.sessionStatus === 'ended' ||
    data?.sessionStatus === 'torn_down' ||
    data?.sessionStatus === 'debriefed';

  const displayCode = data?.joinCode || currentSessionId;

  return (
    <div className="tc-workspace" role="main" aria-label="SimOffice Instructor Command Console">
      {/* Toast Alert anchored bottom-right so it never covers header or KPI bar */}
      {toast && (
        <div
          className={`tc-toast tc-toast--${toast.type}`}
          role="status"
          aria-live="polite"
        >
          {toast.type === 'success' ? (
            <IconCheck size={15} />
          ) : (
            <IconAlertCircle size={15} />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Edge-to-Edge Navigation Bar */}
      <TeacherHeader
        sessionId={currentSessionId}
        joinCode={data?.joinCode}
        sessionStatus={data?.sessionStatus || 'active'}
        startedAt={data?.startedAt}
        timeLimitMinutes={data?.timeLimitMinutes}
        activeTab={isDebriefState ? 'debrief' : activeTab}
        onSelectTab={setActiveTab}
        isManualRefreshing={isManualRefreshing}
        totalStudents={totalStudents}
        onRefresh={() => fetchDashboard(token, currentSessionId, true)}
        onOpenSwitchSession={() => setShowSessionSwitcher(true)}
        onOpenProblemModal={() => setShowProblemModal(true)}
        onStartSession={handleStartSession}
        onCopyResult={(ok) =>
          showToast(
            ok ? `Copied join code "${displayCode}"` : 'Could not copy automatically — copy from header',
            ok ? 'success' : 'error',
          )
        }
        onExit={reset}
      />

      {/* Aerospace Liquid Glass HUD Metric Strip */}
      <TeacherStatsBar
        teams={teams}
        problem={data?.problem}
        isSimulatedDemo={isSimulatedDemo}
        onOpenProblemModal={() => setShowProblemModal(true)}
        onToggleSimulatedDemo={() => {
          const next = !isSimulatedDemo;
          setIsSimulatedDemo(next);
          showToast(
            next
              ? 'Activated 4-desk sandbox preview'
              : 'Switched back to live telemetry',
            'info',
          );
        }}
      />

      {/* Error Alert Banner */}
      {error && (
        <div className="tc-error-banner" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--tc-rose)', fontWeight: 600 }}>
            <IconAlertCircle size={15} color="var(--tc-rose)" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="tc-btn"
            style={{ padding: '4px 10px', fontSize: '11px' }}
            onClick={async () => {
              const fresh = await autoLogin();
              if (fresh) fetchDashboard(fresh, currentSessionId, true);
            }}
            disabled={isAuthenticating}
          >
            {isAuthenticating ? 'Connecting…' : 'Re-Authenticate'}
          </button>
        </div>
      )}

      {/* Main Workspace Body */}
      {activeTab === 'debrief' || isDebriefState ? (
        <TeacherDebriefScreen
          sessionId={currentSessionId}
          joinCode={data?.joinCode}
          sessionStatus={data?.sessionStatus}
          startedAt={data?.startedAt}
          token={token}
          liveTeams={teams}
          onReturnToDashboard={() => setActiveTab('matrix')}
          onNotify={showToast}
        />
      ) : activeTab === 'roster' ? (
        <TeacherRosterView
          teams={teams}
          onSendHint={(teamId, contextLabel) => setHintTarget({ teamId, contextLabel })}
        />
      ) : activeTab === 'broadcast' ? (
        <TeacherCommsView teams={teams} onBroadcast={handleBroadcast} />
      ) : (
        <div className="tc-two-col-workspace">
          {/* Column 1: Main Team Cards */}
          <main className="tc-primary-area" aria-label="Active Teams and Diagnostic Progress">
            <div className="tc-stage-toolbar">
              <div className="tc-filter-pillbox" role="tablist">
                <button
                  type="button"
                  className={`tc-filter-pill ${filterMode === 'all' ? 'tc-filter-pill--active' : ''}`}
                  onClick={() => setFilterMode('all')}
                >
                  All Sectors ({teams.length})
                </button>
                <button
                  type="button"
                  className={`tc-filter-pill ${filterMode === 'in_progress' ? 'tc-filter-pill--active' : ''}`}
                  onClick={() => setFilterMode('in_progress')}
                >
                  In Progress ({teams.filter((t) => t.outcomeState !== 'resolved').length})
                </button>
                <button
                  type="button"
                  className={`tc-filter-pill ${filterMode === 'resolved' ? 'tc-filter-pill--active' : ''}`}
                  onClick={() => setFilterMode('resolved')}
                >
                  Resolved ({teams.filter((t) => t.outcomeState === 'resolved').length})
                </button>
              </div>

              <div className="tc-search-wrap">
                <span className="tc-search-icon-svg" aria-hidden="true">
                  <IconSearch size={14} />
                </span>
                <input
                  type="search"
                  className="tc-search-input-field"
                  placeholder="Search student or sector…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Filter teams"
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {filteredTeams.length > 0 ? (
                filteredTeams.map((team) => (
                  <TeacherTeamCard
                    key={team.teamId}
                    team={team}
                    problem={data?.problem}
                    startedAt={data?.startedAt}
                    onSendHint={(teamId, contextLabel) =>
                      setHintTarget({ teamId, contextLabel })
                    }
                    isSimulatedDemo={isSimulatedDemo}
                  />
                ))
              ) : (
                <div className="tc-empty-card">
                  <IconCpu size={32} color="var(--tc-navy)" />
                  <h3 style={{ margin: '12px 0 6px', fontSize: '16px', color: 'var(--tc-navy)', fontWeight: 800 }}>
                    {searchQuery ? 'No matching teams found' : 'Awaiting Student Arrivals'}
                  </h3>
                  <p style={{ margin: 0, fontSize: '13px', color: 'var(--tc-text-muted)' }}>
                    {searchQuery
                      ? 'Try clearing your search query or switching filters.'
                      : `Students can join using code "${displayCode}".`}
                  </p>
                </div>
              )}
            </div>
          </main>

          {/* Column 2: Right Sidebar */}
          <TeacherSidebar
            teams={teams}
            problem={data?.problem}
            onBroadcast={handleBroadcast}
            onSendHint={handleSendHint}
            onOpenEndSession={() => setShowEndSessionModal(true)}
            onOpenProblemModal={() => setShowProblemModal(true)}
          />
        </div>
      )}

      {/* Modals */}
      <TeacherHintModal
        isOpen={hintTarget !== null}
        teams={teams}
        problem={data?.problem}
        selectedTeamId={hintTarget?.teamId || null}
        contextLabel={hintTarget?.contextLabel}
        onClose={() => setHintTarget(null)}
        onSendHint={handleSendHint}
      />

      <TeacherEndSessionModal
        isOpen={showEndSessionModal}
        teams={teams}
        onClose={() => setShowEndSessionModal(false)}
        onConfirmEnd={handleEndSession}
      />

      <TeacherSessionSwitcherModal
        isOpen={showSessionSwitcher}
        token={token}
        currentSessionId={currentSessionId}
        onClose={() => setShowSessionSwitcher(false)}
        onSwitchSession={handleSwitchSession}
        onOpenNewProblemRoom={() => setShowProblemModal(true)}
      />

      <TeacherProblemModal
        isOpen={showProblemModal}
        token={token}
        currentSessionId={displayCode}
        currentSessionStatus={data?.sessionStatus}
        currentProblemKey={data?.problem?.key}
        onClose={() => setShowProblemModal(false)}
        onAssignProblem={handleAssignProblem}
        onLaunchNewRoom={handleLaunchNewRoom}
      />
    </div>
  );
}
