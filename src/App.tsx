import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, CheckCircle2, Sparkles } from 'lucide-react';
import { BottomTray } from './components/BottomTray';
import { JournalModal } from './components/JournalModal';
import { ProgressPanel } from './components/ProgressPanel';
import { ReagentDrawer } from './components/ReagentDrawer';
import { TopHud } from './components/TopHud';
import {
  ACHIEVEMENTS,
  DISCOVERIES,
  GUIDED_CHALLENGES,
  REAGENTS,
  getLevelFromXp
} from './data/chemistryData';
import {
  createInitialBeakerState,
  evaluateBeakerSnapshot,
  stepBeakerSimulation
} from './engine/chemistryEngine';
import { LabSceneManager } from './three/LabSceneManager';
import {
  BeakerState,
  GameMode,
  PlayerProgress,
  ReagentDef,
  ToolId
} from './types/chemistry';
import { soundEngine } from './utils/soundEngine';

const STORAGE_KEY = 'science-ahead-8-mixture-lab-v1';

interface ToastBanner {
  id: string;
  kind: 'discovery' | 'mission' | 'achievement' | 'info';
  title: string;
  subtitle: string;
  xp?: number;
}

const DEFAULT_PROGRESS: PlayerProgress = {
  xp: 0,
  level: 1,
  completedChallenges: [],
  unlockedDiscoveries: [],
  unlockedAchievements: [],
  experimentsRun: 0,
  separationsPerformed: 0
};

function loadProgress(): PlayerProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    return {
      ...DEFAULT_PROGRESS,
      ...parsed,
      completedChallenges: Array.isArray(parsed.completedChallenges) ? parsed.completedChallenges : [],
      unlockedDiscoveries: Array.isArray(parsed.unlockedDiscoveries) ? parsed.unlockedDiscoveries : [],
      unlockedAchievements: Array.isArray(parsed.unlockedAchievements) ? parsed.unlockedAchievements : []
    };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<LabSceneManager | null>(null);

  const [mode, setMode] = useState<GameMode>('guided');
  const [challengeIdx, setChallengeIdx] = useState(0);
  const [beakerState, setBeakerState] = useState<BeakerState>(createInitialBeakerState);
  const [progress, setProgress] = useState<PlayerProgress>(loadProgress);
  const [isMuted, setIsMuted] = useState(false);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<'none' | 'reagents' | 'progress'>('none');
  const [isDragOverCanvas, setIsDragOverCanvas] = useState(false);
  const [toast, setToast] = useState<ToastBanner | null>(null);

  const snapshot = useMemo(() => evaluateBeakerSnapshot(beakerState), [beakerState]);
  const levelInfo = useMemo(() => getLevelFromXp(progress.xp), [progress.xp]);
  const activeChallenge = GUIDED_CHALLENGES[challengeIdx] ?? GUIDED_CHALLENGES[0];

  const showToast = useCallback((banner: Omit<ToastBanner, 'id'>) => {
    setToast({ ...banner, id: `${Date.now()}-${Math.random()}` });
  }, []);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Persist progress
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // ignore storage quota errors
    }
  }, [progress]);

  // Mount Three.js 3D Lab Scene once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const manager = new LabSceneManager(mount);
    sceneRef.current = manager;
    return () => {
      manager.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Sync simulation snapshot to 3D scene
  useEffect(() => {
    sceneRef.current?.syncSimulation(beakerState, snapshot);
    if (snapshot.bubbleRate > 0.55) {
      soundEngine.playFizzBurst();
    }
  }, [beakerState, snapshot]);

  // Real-time chemistry kinetics loop (20 Hz)
  useEffect(() => {
    const interval = window.setInterval(() => {
      setBeakerState((prev) => stepBeakerSimulation(prev, 0.05));
    }, 50);
    return () => window.clearInterval(interval);
  }, []);

  // Keyboard shortcut 'H' to toggle HUD
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'h' || e.key === 'H') {
        setHudCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const unlockDiscoveryAndCheckProgress = useCallback(
    (discoveryId: string | null, isSeparationAction = false) => {
      setProgress((prev) => {
        let xpGain = 0;
        let nextDiscoveries = prev.unlockedDiscoveries;
        let nextChallenges = prev.completedChallenges;
        let nextAchievements = [...prev.unlockedAchievements];
        const nextSeparations = prev.separationsPerformed + (isSeparationAction ? 1 : 0);

        if (discoveryId && !nextDiscoveries.includes(discoveryId)) {
          const entry = DISCOVERIES.find((d) => d.id === discoveryId);
          if (entry) {
            nextDiscoveries = [...nextDiscoveries, discoveryId];
            xpGain += entry.xpReward;
            soundEngine.playDiscoveryChime();
            showToast({
              kind: 'discovery',
              title: `Discovered: ${entry.title}`,
              subtitle: entry.keyTakeaway,
              xp: entry.xpReward
            });
          }
        }

        // Check if any guided challenge is satisfied by this discovery
        if (discoveryId) {
          for (const ch of GUIDED_CHALLENGES) {
            if (ch.targetDiscoveryId === discoveryId && !nextChallenges.includes(ch.id)) {
              nextChallenges = [...nextChallenges, ch.id];
              xpGain += ch.xpReward;
              if (ch.id === activeChallenge.id) {
                soundEngine.playDiscoveryChime();
                showToast({
                  kind: 'mission',
                  title: `Mission ${ch.number} Complete: ${ch.title}`,
                  subtitle: 'Great work! Advance to the next Book 8 mission anytime.',
                  xp: ch.xpReward
                });
              }
            }
          }
        }

        // Evaluate achievements
        const grantAch = (id: string) => {
          if (!nextAchievements.includes(id)) {
            const def = ACHIEVEMENTS.find((a) => a.id === id);
            if (def) {
              nextAchievements.push(id);
              xpGain += def.xpReward;
              showToast({
                kind: 'achievement',
                title: `Achievement Unlocked: ${def.title}`,
                subtitle: def.description,
                xp: def.xpReward
              });
            }
          }
        };

        if (prev.experimentsRun >= 1) grantAch('ach_first_mix');
        const solutionCount = ['disc_salt_solution', 'disc_sugar_solution', 'disc_copper_solution'].filter((id) =>
          nextDiscoveries.includes(id)
        ).length;
        if (solutionCount >= 3) grantAch('ach_three_solutions');
        if (nextSeparations >= 3) grantAch('ach_separator');
        if (
          nextDiscoveries.includes('disc_baking_soda_vinegar') ||
          nextDiscoveries.includes('disc_effervescent_fizz')
        ) {
          grantAch('ach_gas_producer');
        }
        if (
          nextDiscoveries.includes('disc_evaporation_crystals') ||
          nextDiscoveries.includes('disc_copper_crystals')
        ) {
          grantAch('ach_crystal_grower');
        }
        if (
          nextDiscoveries.includes('disc_ph_indicator') &&
          nextDiscoveries.includes('disc_starch_iodine')
        ) {
          grantAch('ach_color_detective');
        }
        if (nextChallenges.length >= 5) grantAch('ach_half_book');
        if (nextChallenges.length >= 10) grantAch('ach_master_scientist');

        const nextXp = prev.xp + xpGain;
        const nextLevel = getLevelFromXp(nextXp).level;

        return {
          ...prev,
          xp: nextXp,
          level: nextLevel,
          completedChallenges: nextChallenges,
          unlockedDiscoveries: nextDiscoveries,
          unlockedAchievements: nextAchievements,
          separationsPerformed: nextSeparations
        };
      });
    },
    [activeChallenge.id, showToast]
  );

  // Trigger discovery checks whenever snapshot.discoveryId updates
  useEffect(() => {
    if (snapshot.discoveryId) {
      unlockDiscoveryAndCheckProgress(snapshot.discoveryId, false);
    }
  }, [snapshot.discoveryId, unlockDiscoveryAndCheckProgress]);

  const handleAddReagent = useCallback((reagent: ReagentDef) => {
    soundEngine.playDrop(reagent.category !== 'solid');
    sceneRef.current?.triggerPourEffect(reagent.colorHex);

    setBeakerState((prev) => {
      const currentCount = prev.items[reagent.id] ?? 0;
      const nextItems = {
        ...prev.items,
        [reagent.id]: Math.min(5, currentCount + 1)
      };
      const isAqueousAdd = ['water', 'vinegar', 'lemon', 'limewater', 'ethanol'].includes(reagent.id);
      const nextEvap = isAqueousAdd ? Math.max(0, prev.evaporation - 0.5) : prev.evaporation;
      return {
        ...prev,
        items: nextItems,
        evaporation: nextEvap,
        lastActionLabel: `Added ${reagent.name}`,
        lastActionTime: Date.now()
      };
    });

    setProgress((prev) => ({ ...prev, experimentsRun: prev.experimentsRun + 1 }));
  }, []);

  const handleRemoveItem = useCallback((id: string) => {
    setBeakerState((prev) => {
      const nextItems = { ...prev.items };
      delete nextItems[id];
      const nextDissolve = { ...prev.dissolveProgress };
      delete nextDissolve[id];
      return {
        ...prev,
        items: nextItems,
        dissolveProgress: nextDissolve
      };
    });
  }, []);

  const handleResetBeaker = useCallback(() => {
    setBeakerState(createInitialBeakerState());
  }, []);

  const handleUseTool = useCallback(
    (toolId: ToolId) => {
      if (toolId === 'stirrer') {
        soundEngine.playStir();
        setBeakerState((prev) => ({
          ...prev,
          isStirring: !prev.isStirring
        }));
        return;
      }

      if (toolId === 'burner') {
        setBeakerState((prev) => ({
          ...prev,
          isHeating: !prev.isHeating
        }));
        return;
      }

      if (toolId === 'magnet') {
        const hasIron = (beakerState.items.iron ?? 0) > 0;
        if (!hasIron) {
          showToast({
            kind: 'info',
            title: 'No Magnetic Solids Found',
            subtitle: 'Add Iron Filings (Fe) to see the Bar Magnet pull them out!'
          });
          return;
        }
        const hadOtherMatter = Object.keys(beakerState.items).some((k) => k !== 'iron' && (beakerState.items[k] ?? 0) > 0);
        soundEngine.playMagnetSnap();
        sceneRef.current?.triggerToolAnimation('magnet');
        window.setTimeout(() => {
          setBeakerState((prev) => {
            const nextItems = { ...prev.items };
            delete nextItems.iron;
            return { ...prev, items: nextItems, lastActionLabel: 'Separated Iron with Magnet' };
          });
          if (hadOtherMatter) {
            unlockDiscoveryAndCheckProgress('disc_magnetic_separation', true);
          }
        }, 700);
        return;
      }

      if (toolId === 'filter') {
        const hasInsoluble =
          (beakerState.items.sand ?? 0) > 0 ||
          (beakerState.items.iron ?? 0) > 0 ||
          (beakerState.items.cornstarch ?? 0) > 0 ||
          snapshot.precipitateAmount > 0.1;
        const hasLiquid = snapshot.liquidLevel > 0.05;

        if (!hasLiquid) {
          showToast({
            kind: 'info',
            title: 'Liquid Needed for Filtration',
            subtitle: 'Add water to form a suspension before pouring through filter paper.'
          });
          return;
        }
        if (!hasInsoluble) {
          showToast({
            kind: 'info',
            title: 'Nothing Trapped on Filter Paper',
            subtitle: 'Dissolved solutes (like salt or sugar) pass right through filter paper! Try Sand.'
          });
          return;
        }

        const hadSand = (beakerState.items.sand ?? 0) > 0;
        soundEngine.playFilterDrip();
        sceneRef.current?.triggerToolAnimation(
          'filter',
          hadSand ? '#D4A373' : snapshot.precipitateColor ?? '#F8FAFC',
          snapshot.liquidColor
        );

        setBeakerState((prev) => {
          const nextItems = { ...prev.items };
          delete nextItems.sand;
          delete nextItems.iron;
          delete nextItems.cornstarch;
          return {
            ...prev,
            items: nextItems,
            lastActionLabel: 'Filtered out insoluble residue'
          };
        });
        unlockDiscoveryAndCheckProgress(hadSand ? 'disc_filtration_sand' : null, true);
        return;
      }

      if (toolId === 'separator') {
        const hasLayeredMix =
          (snapshot.hasOilLayer && snapshot.liquidLevel >= 0.05) ||
          snapshot.hasHoneyLayer ||
          snapshot.hasGlycerinLayer;
        if (!hasLayeredMix) {
          showToast({
            kind: 'info',
            title: 'Requires Immiscible Layers',
            subtitle: 'Combine Cooking Oil, Water, Glycerin, or Honey first to decant the lower layer.'
          });
          return;
        }
        soundEngine.playFilterDrip();
        sceneRef.current?.triggerToolAnimation('separator');
        setBeakerState((prev) => {
          const nextItems = { ...prev.items };
          if (prev.items.honey) {
            delete nextItems.honey;
          } else if (prev.items.glycerin) {
            delete nextItems.glycerin;
          } else {
            delete nextItems.water;
            delete nextItems.vinegar;
            delete nextItems.lemon;
            delete nextItems.limewater;
            delete nextItems.ethanol;
            delete nextItems.red_dye;
          }
          return {
            ...prev,
            items: nextItems,
            lastActionLabel: 'Decanted denser bottom liquid layer'
          };
        });
        unlockDiscoveryAndCheckProgress('disc_decant_oil_water', true);
      }
    },
    [beakerState.items, showToast, snapshot, unlockDiscoveryAndCheckProgress]
  );

  // Canvas Drag & Drop handlers
  const handleCanvasDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragOverCanvas) {
      setIsDragOverCanvas(true);
      sceneRef.current?.setDraggingOver(true);
    }
  };

  const handleCanvasDragLeave = () => {
    setIsDragOverCanvas(false);
    sceneRef.current?.setDraggingOver(false);
  };

  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOverCanvas(false);
    sceneRef.current?.setDraggingOver(false);

    const type = e.dataTransfer.getData('application/x-lab-type');
    const id = e.dataTransfer.getData('application/x-lab-id');
    if (type === 'reagent') {
      const def = REAGENTS.find((r) => r.id === id);
      if (def) handleAddReagent(def);
    } else if (type === 'tool') {
      handleUseTool(id as ToolId);
    }
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    soundEngine.setMuted(next);
  };

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-950">
      {/* Dedicated Isolated 3D WebGL Viewport + Drop Target */}
      <div
        ref={canvasMountRef}
        onDragOver={handleCanvasDragOver}
        onDragLeave={handleCanvasDragLeave}
        onDrop={handleCanvasDrop}
        className="fixed inset-0 h-full w-full"
      />

      {/* Drag-Over Visual Cue */}
      {isDragOverCanvas && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-30 flex justify-center">
          <div className="rounded-xl border border-sky-400/60 bg-slate-900/90 px-4 py-2 text-xs font-semibold text-sky-200 shadow-lg">
            Drop onto the 3D beaker to add to your experiment
          </div>
        </div>
      )}

      {/* Discovery / Mission / Achievement Notification Toast */}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-36 z-30 flex justify-center px-4 md:top-20">
          <div className="pointer-events-auto flex max-w-md items-start gap-3 rounded-2xl border border-emerald-400/40 bg-slate-900/95 px-4 py-3 shadow-2xl">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
              {toast.kind === 'achievement' ? (
                <Award className="h-4 w-4 text-amber-300" />
              ) : toast.kind === 'mission' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <Sparkles className="h-4 w-4 text-sky-400" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-display text-xs font-bold text-white">{toast.title}</h4>
                {toast.xp && (
                  <span className="font-mono text-[11px] font-semibold text-amber-300 tabular-nums">
                    +{toast.xp} XP
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-300">{toast.subtitle}</p>
            </div>
          </div>
        </div>
      )}

      {/* Unified Top HUD + Mobile Drawer Toggles (never overlap) */}
      {!hudCollapsed && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col gap-2 px-3 pt-2.5 md:px-5 md:pt-3.5">
          <TopHud
            mode={mode}
            onModeChange={setMode}
            level={levelInfo.level}
            progressPct={levelInfo.progressPct}
            xp={progress.xp}
            isMuted={isMuted}
            onToggleMute={handleToggleMute}
            onOpenJournal={() => setJournalOpen(true)}
            onResetBeaker={handleResetBeaker}
            onResetCamera={() => sceneRef.current?.resetCamera()}
          />

          <div className="pointer-events-auto flex items-center justify-between gap-2 md:hidden">
            <button
              type="button"
              onClick={() => setMobilePanel((p) => (p === 'reagents' ? 'none' : 'reagents'))}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-lg cursor-pointer ${
                mobilePanel === 'reagents'
                  ? 'border-sky-400 bg-sky-500 text-slate-950'
                  : 'border-white/15 bg-slate-900/92 text-sky-300'
              }`}
            >
              {mobilePanel === 'reagents' ? 'Hide Substances' : 'Substances & Water'}
            </button>
            <button
              type="button"
              onClick={() => setMobilePanel((p) => (p === 'progress' ? 'none' : 'progress'))}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-lg cursor-pointer ${
                mobilePanel === 'progress'
                  ? 'border-amber-400 bg-amber-400 text-slate-950'
                  : 'border-white/15 bg-slate-900/92 text-amber-300'
              }`}
            >
              {mobilePanel === 'progress' ? 'Hide Missions' : 'Missions & Readout'}
            </button>
          </div>
        </div>
      )}

      {/* Left Reagent & Tool Drawer */}
      {!hudCollapsed && (
        <ReagentDrawer
          mode={mode}
          suggestedItems={activeChallenge.suggestedItems}
          suggestedTools={activeChallenge.suggestedTools}
          onAddReagent={(reagent) => {
            handleAddReagent(reagent);
            setMobilePanel('none');
          }}
          onUseTool={(toolId) => {
            handleUseTool(toolId);
            setMobilePanel('none');
          }}
          isHeating={beakerState.isHeating}
          isStirring={beakerState.isStirring}
          mobileOpen={mobilePanel === 'reagents'}
          onCloseMobile={() => setMobilePanel('none')}
        />
      )}

      {/* Right Progress Tracker & Live Mixture Inspector */}
      {!hudCollapsed && (
        <ProgressPanel
          mode={mode}
          progress={progress}
          levelInfo={levelInfo}
          snapshot={snapshot}
          temperature={beakerState.temperature}
          activeChallenge={activeChallenge}
          onPrevChallenge={() =>
            setChallengeIdx((i) => (i - 1 + GUIDED_CHALLENGES.length) % GUIDED_CHALLENGES.length)
          }
          onNextChallenge={() =>
            setChallengeIdx((i) => (i + 1) % GUIDED_CHALLENGES.length)
          }
          onOpenJournal={() => setJournalOpen(true)}
          mobileOpen={mobilePanel === 'progress'}
          onCloseMobile={() => setMobilePanel('none')}
        />
      )}

      {/* Bottom Mixing Hotbar & Collapse Toggle */}
      <BottomTray
        beakerState={beakerState}
        hudCollapsed={hudCollapsed}
        onToggleHud={() => setHudCollapsed((p) => !p)}
        onRemoveItem={handleRemoveItem}
        onUseTool={handleUseTool}
        onResetBeaker={handleResetBeaker}
        onOpenReagents={() => setMobilePanel('reagents')}
      />

      {/* Lab Journal Modal */}
      <JournalModal
        open={journalOpen}
        onClose={() => setJournalOpen(false)}
        progress={progress}
        onSelectChallenge={(idx) => {
          setMode('guided');
          setChallengeIdx(idx);
          handleResetBeaker();
        }}
      />
    </main>
  );
}
