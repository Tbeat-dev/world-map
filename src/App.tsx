import { useEffect, useRef, useState } from 'react';
import {
  SlidersHorizontal,
  X,
  RefreshCw,
  TreePine,
  Leaf,
  Mountain,
  Waves,
  Landmark,
  Church,
  Home,
  Grape,
  Shield,
  Map as MapIcon,
  Plane,
  Compass,
  Flame,
  Sparkles,
  Skull,
  Anchor,
  Sun,
} from 'lucide-react';
import { createValleyWorld } from './world.js';
import { SETTLEMENT_LANDMARKS } from './settlements.js';
import { WORLD_SIZE } from './worldConfig.js';
import { POI_TYPE_META } from './worldData.js';

type TimeOfDay = 'morning' | 'noon' | 'golden' | 'night';
type TravelTab = 'settlements' | 'regions';

interface ValleyStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  biomeId: string;
  biomeName: string;
}

interface ValleyController {
  setMinimapCanvas: (el: HTMLCanvasElement | null) => void;
  setWorldMapCanvas: (el: HTMLCanvasElement | null) => void;
  setMinimapZoom: (span: number) => void;
  handleMinimapClick: (ox: number, oy: number, w: number, h: number) => void;
  handleWorldMapClick: (ox: number, oy: number, w: number, h: number) => void;
  teleportToLandmark: (id: string) => void;
  setFlyMode: (enabled: boolean) => void;
  setTimeOfDay: (preset: TimeOfDay) => void;
  setWindStrength: (val: number) => void;
  setRetroPixel: (enabled: boolean) => void;
  regenerate: () => number;
  dispose: () => void;
}

const TIME_OPTIONS: Array<{ id: TimeOfDay; label: string }> = [
  { id: 'morning', label: 'Sáng' },
  { id: 'noon', label: 'Trưa' },
  { id: 'golden', label: 'Vàng' },
  { id: 'night', label: 'Đêm' },
];

const QUICK_REGIONS_QUESTS = [
  { id: 'autumn', label: 'Rừng Thu', Icon: Leaf },
  { id: 'snow', label: 'Đỉnh Tuyết', Icon: Mountain },
  { id: 'wetland', label: 'Đầm Hồ', Icon: Waves },
  { id: 'harbor_lighthouse', label: 'Hải Đăng Nam', Icon: Anchor },
  { id: 'dungeon_north', label: 'Hầm Băng Sơn', Icon: Skull },
  { id: 'ruin_meadow', label: 'Đền Cổ Nam', Icon: Sparkles },
  { id: 'bandit_camp_meadow', label: 'Trại Thảo Nguyên', Icon: Flame },
  { id: 'snow_altar', label: 'Tế Đàn Tuyết', Icon: Sun },
];

const SETTLEMENT_ICONS: Record<string, typeof Landmark> = {
  city_overview: Compass,
  city_topdown: MapIcon,
  city_street: Home,
  city_bridge: Landmark,
  cathedral: Church,
  windrise: TreePine,
  banyan_under: Sparkles,
  springvale: Home,
  dawn_winery: Grape,
  watchpost: Shield,
};

const MAP_LEGEND = [
  { label: 'Thành & Làng', color: '#e5cf9c' },
  { label: POI_TYPE_META.camp.label, color: POI_TYPE_META.camp.color },
  { label: POI_TYPE_META.ruin.label, color: POI_TYPE_META.ruin.color },
  { label: POI_TYPE_META.dungeon.label, color: POI_TYPE_META.dungeon.color },
  { label: POI_TYPE_META.harbor.label, color: POI_TYPE_META.harbor.color },
  { label: POI_TYPE_META.altar.label, color: POI_TYPE_META.altar.color },
];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const worldMapRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<ValleyController | null>(null);

  const [panelOpen, setPanelOpen] = useState(false);
  const [worldMapOpen, setWorldMapOpen] = useState(false);
  const [travelTab, setTravelTab] = useState<TravelTab>('settlements');
  const [minimapZoom, setMinimapZoom] = useState<number>(WORLD_SIZE);
  const [flyMode, setFlyMode] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('noon');
  const [windStrength, setWindStrength] = useState(1.0);
  const [retroPixel, setRetroPixel] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [stats, setStats] = useState<ValleyStats>({
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    biomeId: 'meadow',
    biomeName: 'Thung lũng Thảo nguyên',
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const controller = createValleyWorld(container, {
      initialTimeOfDay: 'noon',
      initialWindStrength: 1.0,
      initialRetroPixel: false,
      initialMinimapZoom: WORLD_SIZE,
      onStats: (nextStats: ValleyStats) => {
        setStats(nextStats);
      },
      onFlyChange: (flying: boolean) => {
        setFlyMode(flying);
      },
      onContextLost: (lost: boolean) => {
        setContextLost(lost);
      },
    }) as ValleyController;

    worldRef.current = controller;
    if (minimapRef.current) {
      controller.setMinimapCanvas(minimapRef.current);
    }

    return () => {
      controller.dispose();
      worldRef.current = null;
    };
  }, []);

  // Bind/unbind fullscreen World Map canvas whenever modal opens/closes
  useEffect(() => {
    if (worldMapOpen && worldMapRef.current) {
      worldRef.current?.setWorldMapCanvas(worldMapRef.current);
    } else {
      worldRef.current?.setWorldMapCanvas(null);
    }
  }, [worldMapOpen]);

  // Global keyboard shortcuts: M toggles World Map, Escape closes it
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyM') {
        e.preventDefault();
        setWorldMapOpen((prev) => !prev);
      } else if (e.code === 'Escape') {
        setWorldMapOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    worldRef.current?.handleMinimapClick(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
  };

  const handleWorldMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    worldRef.current?.handleWorldMapClick(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
    setWorldMapOpen(false);
  };

  const handleZoomToggle = (span: number) => {
    setMinimapZoom(span);
    worldRef.current?.setMinimapZoom(span);
  };

  const handleFlyToggle = () => {
    worldRef.current?.setFlyMode(!flyMode);
  };

  const handleTimeChange = (next: TimeOfDay) => {
    setTimeOfDay(next);
    worldRef.current?.setTimeOfDay(next);
  };

  const handleWindChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = parseFloat(e.target.value);
    setWindStrength(next);
    worldRef.current?.setWindStrength(next);
  };

  const handleResolutionToggle = (retro: boolean) => {
    setRetroPixel(retro);
    worldRef.current?.setRetroPixel(retro);
  };

  const handleRegenerate = () => {
    worldRef.current?.regenerate();
  };

  return (
    <div
      className="relative w-screen h-screen overflow-hidden"
      data-time={timeOfDay}
      data-biome={stats.biomeId}
      data-retro={retroPixel ? '1' : '0'}
      data-fly={flyMode ? '1' : '0'}
    >
      {/* Dedicated isolated WebGL canvas host */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Top-left quiet title + active biome readout */}
      <header className="pointer-events-none fixed top-4 left-4 z-10 flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[var(--panel-bg-soft)] border border-[var(--panel-border)]">
        <h1 className="text-[14px] font-semibold tracking-tight text-[var(--text-main)] whitespace-nowrap">
          Lục Địa Gió
        </h1>
        <span aria-hidden="true" className="text-[var(--text-muted)] text-xs">
          ·
        </span>
        <span
          className="text-[12px] text-[var(--accent)] whitespace-nowrap"
          data-testid="active-biome"
        >
          {stats.biomeName}
        </span>
      </header>

      {/* Top-right compact toggle button & collapsible control panel */}
      <div className="fixed top-4 right-4 z-20 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => setPanelOpen((v) => !v)}
          aria-expanded={panelOpen}
          aria-controls="valley-settings-panel"
          aria-label={panelOpen ? 'Đóng bảng tinh chỉnh' : 'Mở bảng tinh chỉnh'}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium text-[var(--text-main)] bg-[var(--panel-bg)] hover:bg-[#15261d] border border-[var(--panel-border)] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          {panelOpen ? (
            <X className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          ) : (
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)]" />
          )}
          <span>{panelOpen ? 'Đóng' : 'Tinh chỉnh'}</span>
        </button>

        {panelOpen && (
          <section
            id="valley-settings-panel"
            aria-label="Bảng tinh chỉnh đại lục 3D"
            className="w-[272px] rounded-xl p-4 bg-[var(--panel-bg)] border border-[var(--panel-border)] text-[var(--text-main)] shadow-xl"
          >
            {/* Performance stats */}
            <div className="grid grid-cols-3 gap-2 pb-3 mb-3 border-b border-[var(--panel-border-subtle)]">
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">FPS</div>
                <div
                  className="font-mono-tabular text-[13px] font-medium text-[var(--accent)]"
                  data-testid="stat-fps"
                >
                  {stats.fps}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">Draw</div>
                <div
                  className="font-mono-tabular text-[13px] font-medium"
                  data-testid="stat-draws"
                >
                  {stats.drawCalls}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">Tris</div>
                <div
                  className="font-mono-tabular text-[13px] font-medium"
                  data-testid="stat-tris"
                >
                  {(stats.triangles / 1000).toFixed(1)}k
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[12px] pb-3 mb-3 border-b border-[var(--panel-border-subtle)]">
              <span className="text-[var(--text-muted)]">Vùng hiện tại</span>
              <span className="font-medium text-[var(--text-main)]">{stats.biomeName}</span>
            </div>

            {/* Time of day lighting selector */}
            <div className="mb-3.5">
              <div className="text-[12px] text-[var(--text-muted)] mb-2">Ánh sáng</div>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[var(--panel-well)]">
                {TIME_OPTIONS.map((opt) => {
                  const active = timeOfDay === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleTimeChange(opt.id)}
                      aria-pressed={active}
                      className={`px-1.5 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                        active
                          ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Wind strength slider */}
            <div className="mb-3.5">
              <div className="flex items-center justify-between mb-2">
                <label htmlFor="wind-slider" className="text-[12px] text-[var(--text-muted)]">
                  Độ mạnh gió
                </label>
                <span className="font-mono-tabular text-[12px] text-[var(--accent)]">
                  {windStrength.toFixed(1)}x
                </span>
              </div>
              <input
                id="wind-slider"
                type="range"
                min={0}
                max={2.2}
                step={0.1}
                value={windStrength}
                onChange={handleWindChange}
                className="valley-slider"
              />
            </div>

            {/* Resolution switch */}
            <div className="mb-4">
              <div className="text-[12px] text-[var(--text-muted)] mb-2">Độ phân giải</div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--panel-well)]">
                <button
                  type="button"
                  onClick={() => handleResolutionToggle(false)}
                  aria-pressed={!retroPixel}
                  className={`px-2 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                    !retroPixel
                      ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  Sắc nét
                </button>
                <button
                  type="button"
                  onClick={() => handleResolutionToggle(true)}
                  aria-pressed={retroPixel}
                  className={`px-2 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                    retroPixel
                      ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  Retro 0.5x
                </button>
              </div>
            </div>

            {/* Regenerate random continent */}
            <button
              type="button"
              onClick={handleRegenerate}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-[12px] font-semibold text-[var(--accent-text)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5f8d6]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Tạo đại lục mới</span>
            </button>
          </section>
        )}
      </div>

      {/* Bottom-left compact Pixel Minimap (with 900m / 2800m zoom + M World Map button) + 2-tab Quick Travel */}
      <aside
        aria-label="Bản đồ nhỏ và điểm đến"
        className="fixed bottom-4 left-4 z-20 flex items-end gap-2.5"
      >
        <div className="flex flex-col gap-1.5 p-1.5 rounded-xl bg-[var(--panel-bg)] border border-[var(--panel-border)] shadow-lg">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[var(--panel-well)]">
              <button
                type="button"
                onClick={() => handleZoomToggle(900)}
                aria-pressed={minimapZoom === 900}
                data-testid="minimap-zoom-900"
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                  minimapZoom === 900
                    ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                900m
              </button>
              <button
                type="button"
                onClick={() => handleZoomToggle(WORLD_SIZE)}
                aria-pressed={minimapZoom === WORLD_SIZE}
                data-testid="minimap-zoom-2800"
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                  minimapZoom === WORLD_SIZE
                    ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                2800m
              </button>
            </div>
            <button
              type="button"
              onClick={() => setWorldMapOpen(true)}
              data-testid="open-worldmap-btn"
              title="Mở bản đồ thế giới (phím M)"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium text-[var(--accent)] bg-[var(--active-tab)] hover:bg-[#234031] border border-[var(--panel-border)] cursor-pointer transition-colors"
            >
              <MapIcon className="w-3 h-3" />
              <span>M</span>
            </button>
          </div>
          <canvas
            ref={minimapRef}
            width={160}
            height={160}
            onClick={handleMinimapClick}
            data-testid="pixel-minimap"
            title="Bấm lên bản đồ để dịch chuyển tới đó"
            aria-label="Bản đồ nhỏ đại lục, bấm để dịch chuyển"
            className="w-[144px] h-[144px] sm:w-[152px] sm:h-[152px] rounded-lg cursor-crosshair pixelated-canvas block"
          />
        </div>

        {/* 2-tab compact quick-travel panel */}
        <nav
          aria-label="Dịch chuyển nhanh tới thành, làng và vùng Quest"
          className="hidden sm:flex flex-col gap-1.5 p-2 rounded-xl bg-[var(--panel-bg-soft)] border border-[var(--panel-border)] w-[258px]"
        >
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[var(--panel-well)]">
            <button
              type="button"
              onClick={() => setTravelTab('settlements')}
              aria-pressed={travelTab === 'settlements'}
              data-testid="tab-settlements"
              className={`px-2 py-1 rounded text-[10px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                travelTab === 'settlements'
                  ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              Thành &amp; Làng
            </button>
            <button
              type="button"
              onClick={() => setTravelTab('regions')}
              aria-pressed={travelTab === 'regions'}
              data-testid="tab-regions"
              className={`px-2 py-1 rounded text-[10px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                travelTab === 'regions'
                  ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              Vùng &amp; Quest
            </button>
          </div>

          {travelTab === 'settlements' ? (
            <div className="grid grid-cols-2 gap-1">
              {SETTLEMENT_LANDMARKS.map((lm) => {
                const Icon = SETTLEMENT_ICONS[lm.id] || Landmark;
                return (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() => worldRef.current?.teleportToLandmark(lm.id)}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-[var(--text-main)] bg-[var(--panel-bg)] hover:bg-[var(--active-tab)] border border-[var(--panel-border-subtle)] transition-colors cursor-pointer whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  >
                    <Icon className="w-3 h-3 text-[var(--accent)] shrink-0" />
                    <span className="truncate">{lm.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1">
              {QUICK_REGIONS_QUESTS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => worldRef.current?.teleportToLandmark(id)}
                  className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--panel-bg)] hover:bg-[var(--active-tab)] border border-[var(--panel-border-subtle)] transition-colors cursor-pointer whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                >
                  <Icon className="w-3 h-3 text-[var(--accent)] shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>
          )}
        </nav>
      </aside>

      {/* Bottom-right Fly toggle badge + quiet navigation hint */}
      <div className="fixed bottom-4 right-4 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={handleFlyToggle}
          aria-pressed={flyMode}
          data-testid="fly-mode-btn"
          title="Bật/tắt chế độ bay khảo sát (phím F)"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
            flyMode
              ? 'bg-[var(--accent)] text-[var(--accent-text)] border-[var(--accent)]'
              : 'bg-[var(--panel-bg-soft)] text-[var(--text-main)] border-[var(--panel-border)] hover:bg-[var(--active-tab)]'
          }`}
        >
          <Plane className="w-3.5 h-3.5" />
          <span>{flyMode ? 'Đang bay (F)' : 'F Bay'}</span>
        </button>

        <div className="pointer-events-none hidden lg:block px-2.5 py-1 rounded-md text-[11px] text-[var(--text-muted)] bg-[var(--panel-bg-soft)] border border-[var(--panel-border-subtle)]">
          {flyMode
            ? 'WASD bay · Space/E lên · Q/C xuống · Shift nhanh'
            : 'WASD · Shift nhanh · M Bản đồ · Kéo chuột xoay'}
        </div>
      </div>

      {/* Fullscreen World Map Canvas 2D modal (toggle with M) */}
      {worldMapOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bản đồ thế giới 2800m"
          data-testid="worldmap-modal"
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#0a130e]/92 p-4"
        >
          <div className="flex flex-col gap-3 max-w-[min(76vh,732px)] w-full max-h-full rounded-2xl p-4 bg-[var(--panel-bg)] border border-[var(--panel-border)] shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-[14px] font-semibold text-[var(--text-main)]">
                  Bản đồ Đại lục (2800m × 2800m)
                </h2>
                <span className="hidden sm:inline text-[11px] text-[var(--text-muted)]">
                  · Bấm điểm bất kỳ để tới
                </span>
              </div>
              <button
                type="button"
                onClick={() => setWorldMapOpen(false)}
                aria-label="Đóng bản đồ thế giới"
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[var(--text-main)] bg-[var(--panel-well)] hover:bg-[var(--active-tab)] border border-[var(--panel-border-subtle)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Đóng (Esc)</span>
              </button>
            </div>

            <div className="flex justify-center overflow-hidden rounded-xl border border-[var(--panel-border)] bg-[#185688]">
              <canvas
                ref={worldMapRef}
                width={720}
                height={720}
                onClick={handleWorldMapClick}
                data-testid="worldmap-canvas"
                className="w-full max-w-[min(68vh,700px)] aspect-square cursor-crosshair pixelated-canvas block"
              />
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--text-muted)]">
              {MAP_LEGEND.map((item) => (
                <div key={item.label} className="flex items-center gap-1.5">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-sm border border-[#0b130e]"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* WebGL context loss fallback */}
      {contextLost && (
        <div
          role="alert"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#121d16]/95 text-[var(--text-main)] p-6"
        >
          <p className="text-sm text-center">
            Ngữ cảnh đồ họa WebGL bị gián đoạn. Vui lòng tải lại trang để tiếp tục.
          </p>
        </div>
      )}
    </div>
  );
}
