import { useCallback, useEffect, useRef, useState } from 'react';
import { PairingModal } from './components/PairingModal';
import { SevenSegmentDisplay } from './components/SevenSegmentDisplay';
import { SyncSnapshot, useTimerSync } from './hooks/useTimerSync';

const DOUBLE_PRESS_WINDOW_MS = 280;

const IGNORED_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Fn',
  'FnLock',
  'Super',
  'Hyper',
  'Tab',
  'Escape',
  'ContextMenu',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
]);

const SCROLL_KEYS = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
]);

export default function App() {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [modalMode, setModalMode] = useState<'host' | 'join' | null>(null);

  const isRunningRef = useRef(false);
  const startTimeRef = useRef(0);
  const accumulatedMsRef = useRef(0);
  const lastPressTimeRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const initialUrlHandledRef = useRef(false);

  const stopAnimationLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const handleServerSync = useCallback(
    (snapshot: SyncSnapshot) => {
      if (snapshot.isRunning) {
        accumulatedMsRef.current = snapshot.elapsedMs;
        startTimeRef.current = snapshot.receivedAtPerfMs;
        isRunningRef.current = true;
        setIsRunning(true);
        setElapsedMs(snapshot.elapsedMs);
      } else {
        stopAnimationLoop();
        isRunningRef.current = false;
        accumulatedMsRef.current = snapshot.elapsedMs;
        startTimeRef.current = 0;
        setIsRunning(false);
        setElapsedMs(snapshot.elapsedMs);
      }
    },
    [stopAnimationLoop]
  );

  const {
    role,
    roomId,
    connectionState,
    controllerCount,
    displayCount,
    errorMessage,
    setErrorMessage,
    createControllerRoom,
    joinDisplayRoom,
    disconnect,
    emitStart,
    emitStop,
    emitReset,
  } = useTimerSync({ onServerSync: handleServerSync });

  const isDisplayOnly = role === 'display';
  const isController = role === 'controller';

  const resetTimer = useCallback(() => {
    if (isDisplayOnly) return;
    stopAnimationLoop();
    isRunningRef.current = false;
    accumulatedMsRef.current = 0;
    startTimeRef.current = 0;
    setIsRunning(false);
    setElapsedMs(0);

    if (isController) {
      emitReset();
    }
  }, [emitReset, isController, isDisplayOnly, stopAnimationLoop]);

  const toggleTimer = useCallback(() => {
    if (isDisplayOnly) return;
    const now = performance.now();

    if (isRunningRef.current) {
      accumulatedMsRef.current += now - startTimeRef.current;
      isRunningRef.current = false;
      stopAnimationLoop();
      setIsRunning(false);
      setElapsedMs(accumulatedMsRef.current);
      if (isController) {
        emitStop();
      }
    } else {
      startTimeRef.current = now;
      isRunningRef.current = true;
      setIsRunning(true);
      if (isController) {
        emitStart();
      }
    }
  }, [emitStart, emitStop, isController, isDisplayOnly, stopAnimationLoop]);

  const handleSpaceAction = useCallback(() => {
    if (isDisplayOnly) return;
    const now = performance.now();
    const delta = now - lastPressTimeRef.current;

    if (lastPressTimeRef.current > 0 && delta <= DOUBLE_PRESS_WINDOW_MS) {
      lastPressTimeRef.current = 0;
      resetTimer();
      return;
    }

    lastPressTimeRef.current = now;
    toggleTimer();
  }, [isDisplayOnly, resetTimer, toggleTimer]);

  // Auto-join display mode when opened via direct pairing link (?room=XXXXXX&mode=display)
  useEffect(() => {
    if (initialUrlHandledRef.current) return;
    initialUrlHandledRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    const urlMode = params.get('mode');
    if (urlRoom && /^\d{6}$/.test(urlRoom) && urlMode === 'display') {
      void joinDisplayRoom(urlRoom);
    }
  }, [joinDisplayRoom]);

  useEffect(() => {
    if (!isRunning) {
      stopAnimationLoop();
      return;
    }

    const tick = () => {
      if (!isRunningRef.current) return;
      const total = accumulatedMsRef.current + (performance.now() - startTimeRef.current);
      setElapsedMs(total);
      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
    return stopAnimationLoop;
  }, [isRunning, stopAnimationLoop]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (modalMode !== null || isDisplayOnly) return;
      if (event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (IGNORED_KEYS.has(event.key)) return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }

      if (
        (event.key === 'Enter' || event.code === 'Space' || event.key === ' ') &&
        target instanceof HTMLElement &&
        target.closest('button, a')
      ) {
        return;
      }

      if (SCROLL_KEYS.has(event.code) || event.key === ' ') {
        event.preventDefault();
      }

      handleSpaceAction();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSpaceAction, isDisplayOnly, modalMode]);

  const handleOpenHostModal = async () => {
    setErrorMessage(null);
    setModalMode('host');
    if (!isController || !roomId) {
      const currentElapsed = isRunningRef.current
        ? accumulatedMsRef.current + (performance.now() - startTimeRef.current)
        : accumulatedMsRef.current;
      await createControllerRoom(currentElapsed, isRunningRef.current);
    }
  };

  const handleOpenJoinModal = () => {
    setErrorMessage(null);
    setModalMode('join');
  };

  const handleDisconnect = () => {
    disconnect();
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const totalCentiseconds = Math.floor(elapsedMs / 10);
  const centiseconds = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 100;

  const formattedCode = roomId ? `${roomId.slice(0, 3)} ${roomId.slice(3)}` : '';

  return (
    <main className="flex min-h-screen w-full flex-col items-center justify-center bg-[#050505] px-4 py-8 sm:px-8">
      <div className="flex w-full max-w-[1160px] flex-col items-center">
        <SevenSegmentDisplay
          minutes={minutes}
          seconds={seconds}
          centiseconds={centiseconds}
          onToggle={isDisplayOnly ? undefined : handleSpaceAction}
        />

        {isDisplayOnly ? (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-xs text-[#858585] sm:text-sm">
            <span>Display mode</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[#a3a3a3]">Room {formattedCode}</span>
            <span aria-hidden="true">·</span>
            <span>
              {connectionState === 'connecting'
                ? 'Connecting...'
                : controllerCount > 0
                  ? 'Controller connected'
                  : 'Waiting for controller'}
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={handleDisconnect}
              className="whitespace-nowrap shrink-0 text-[#b5b5b5] underline decoration-[#444] underline-offset-4 transition-colors hover:text-[#f5f5f5]"
            >
              Exit display
            </button>
          </div>
        ) : (
          <div className="mt-6 flex flex-col items-center gap-4">
            {isController && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    toggleTimer();
                  }}
                  className="whitespace-nowrap shrink-0 rounded border border-[#2b2928] bg-[#141313] px-5 py-2 text-xs font-medium text-[#f5f5f5] transition-colors hover:border-[#3e3b39] hover:bg-[#1d1c1b] focus-visible:outline-2 focus-visible:outline-[#ff2917]"
                >
                  {isRunning ? 'Stop' : 'Start'}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    resetTimer();
                  }}
                  className="whitespace-nowrap shrink-0 rounded border border-[#22201f] bg-[#0d0c0c] px-4 py-2 text-xs font-medium text-[#b5b5b5] transition-colors hover:border-[#353331] hover:text-[#f5f5f5] focus-visible:outline-2 focus-visible:outline-[#ff2917]"
                >
                  Reset
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center text-xs tracking-wide text-[#787878] sm:text-sm">
              <span>Press any key to start or stop · Double-press any key to reset</span>
              <span aria-hidden="true">·</span>
              {isController && roomId ? (
                <>
                  <span className="font-mono tabular-nums text-[#9a9a9a]">
                    Room {formattedCode} ({displayCount} connected)
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setModalMode('host')}
                    className="whitespace-nowrap shrink-0 text-[#a3a3a3] underline decoration-[#3d3d3d] underline-offset-4 transition-colors hover:text-[#f5f5f5]"
                  >
                    Pairing info
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="whitespace-nowrap shrink-0 text-[#8a8a8a] underline decoration-[#3d3d3d] underline-offset-4 transition-colors hover:text-[#f5f5f5]"
                  >
                    Disconnect
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleOpenHostModal}
                    className="whitespace-nowrap shrink-0 text-[#9e9e9e] underline decoration-[#3d3d3d] underline-offset-4 transition-colors hover:text-[#f5f5f5]"
                  >
                    Connect second display
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={handleOpenJoinModal}
                    className="whitespace-nowrap shrink-0 text-[#8a8a8a] underline decoration-[#3d3d3d] underline-offset-4 transition-colors hover:text-[#f5f5f5]"
                  >
                    Join as display
                  </button>
                </>
              )}
            </div>

            {errorMessage && modalMode === null && (
              <p className="text-xs text-[#ff5a4f]" role="alert">
                {errorMessage}
              </p>
            )}
          </div>
        )}
      </div>

      {modalMode !== null && (
        <PairingModal
          mode={modalMode}
          roomId={roomId}
          connectionState={connectionState}
          displayCount={displayCount}
          errorMessage={errorMessage}
          onClose={() => setModalMode(null)}
          onJoinSubmit={joinDisplayRoom}
          onDisconnect={handleDisconnect}
        />
      )}
    </main>
  );
}
