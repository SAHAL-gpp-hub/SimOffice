/**
 * Root React component for the Shell layer (TDD §9).
 *
 * Mounts over the Babylon.js canvas. Routes between the pre-game screens
 * (Join, Character Creation) based on the Zustand store.
 * Post-login views (WorkstationOverlay, TeacherDashboard, DebriefScreen,
 * ChatPanel, TacticalHintToast) are lazy-loaded so the initial JoinScreen
 * bundle stays minimal.
 */

import { lazy, Suspense, useEffect } from 'react';
import { useShellStore } from './store';
import { JoinScreen } from './JoinScreen';

const WorkstationOverlay = lazy(() =>
  import('./WorkstationOverlay').then((m) => ({ default: m.WorkstationOverlay })),
);
const ChatPanel = lazy(() =>
  import('./ChatPanel').then((m) => ({ default: m.ChatPanel })),
);
const TacticalHintToast = lazy(() =>
  import('./TacticalHintToast').then((m) => ({ default: m.TacticalHintToast })),
);
const TeacherDashboard = lazy(() =>
  import('./TeacherDashboard').then((m) => ({ default: m.TeacherDashboard })),
);
const DebriefScreen = lazy(() =>
  import('./DebriefScreen').then((m) => ({ default: m.DebriefScreen })),
);

export function Shell() {
  const screen = useShellStore((state) => state.screen);

  // Warm Neon Postgres & backend serverless function while active tab is open (every 2 min)
  useEffect(() => {
    const pingHealth = () => {
      if (document.visibilityState === 'hidden') return;
      fetch('/api/health', { cache: 'no-store' }).catch(() => {});
    };
    const warmupTimer = window.setTimeout(pingHealth, 2500);
    const intervalId = window.setInterval(pingHealth, 120_000);
    return () => {
      window.clearTimeout(warmupTimer);
      window.clearInterval(intervalId);
    };
  }, []);

  return (
    <Suspense fallback={null}>
      {/* Join Screen: Loaded immediately with zero lazy-chunk delay */}
      {screen === 'join' && (
        <div className="shell-container shell-container--cinematic">
          <JoinScreen />
        </div>
      )}

      {/* SCR-15 Teacher Dashboard: Full-bleed enterprise operations workspace */}
      {screen === 'teacher-dashboard' && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, width: '100vw', height: '100vh', overflow: 'hidden', background: '#040711', pointerEvents: 'auto' }}>
          <TeacherDashboard />
        </div>
      )}

      {/* M0.4d Post-Session Debrief */}
      {screen === 'debrief' && (
        <div className="shell-container">
          <div className="shell-overlay-bg"></div>
          <DebriefScreen />
        </div>
      )}

      {/* SCR-14: always mounted while in-world, shown when workstation is open */}
      {screen === 'in-world' && <WorkstationOverlay />}

      {/* High-priority tactical teacher guidance toast */}
      {screen === 'in-world' && <TacticalHintToast />}

      {/* SCR-12: Chat Panel */}
      {screen === 'in-world' && <ChatPanel />}
    </Suspense>
  );
}
