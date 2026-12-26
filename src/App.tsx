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
  User,
} from 'lucide-react';
import { createValleyWorld } from './world.js';
import { SETTLEMENT_LANDMARKS } from './settlements.js';
import { WORLD_SIZE } from './worldConfig.js';
import { POI_TYPE_META } from './worldData.js';

type TimeOfDay = 'morning' | 'noon' | 'golden' | 'night';
type TravelTab = 'settlements' | 'regions';

type BlurPresetId = 'off' | 'light' | 'strong';
type QualityPresetId = 'high' | 'medium' | 'low';

interface ValleyStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  internalScale?: number;
  blurStrength?: number;
  nearRadius?: number;
  farCullRadius?: number;
  blurPresetId?: BlurPresetId;
  qualityPreset?: QualityPresetId;
  hour?: number;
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
  setBlurPreset: (presetId: BlurPresetId) => void;
  setQualityPreset: (presetId: QualityPresetId) => void;
  setOptimizerParams: (partial: { nearRadius?: number; midRadius?: number; farCullRadius?: number; blurStrength?: number; blurPresetId?: BlurPresetId }) => void;
  setWorldMapOpen: (open: boolean) => void;
  setFlyMode: (enabled: boolean) => void;
  setPlayMode: (enabled: boolean) => boolean;
  setTimeOfDay: (preset: TimeOfDay) => void;
  setDayHour: (hour: number) => void;
  setSkyAutoCycle: (enabled: boolean) => void;
  setSkyRotationDeg: (deg: number) => void;
  setSkyExposure: (val: number) => void;
  uploadSkyHDRI: (slotKey: 'morning' | 'noon' | 'sunset' | 'night', file: File) => Promise<{ ok: boolean; reason?: string }>;
  setWindStrength: (val: number) => void;
  setCloudShadowStrength: (val: number) => void;
  setStylizedEnabled: (enabled: boolean) => void;
  setNearShadowsEnabled: (enabled: boolean) => void;
  setWaterPixelDensity: (ppm: number) => void;
  setWaterPixelAnim: (enabled: boolean) => void;
  setRetroPixel: (enabled: boolean) => void;
  openKitShowroom: (houseIndex?: number) => Promise<unknown>;
  focusShowroomHouse: (houseIndex?: number) => void;
  regenerate: () => number;
  dispose: () => void;
}

const TIME_OPTIONS: Array<{ id: TimeOfDay; slot: 'morning' | 'noon' | 'sunset' | 'night'; label: string; hour: number }> = [
  { id: 'morning', slot: 'morning', label: 'Sáng', hour: 7.3 },
  { id: 'noon', slot: 'noon', label: 'Trưa', hour: 12.5 },
  { id: 'golden', slot: 'sunset', label: 'Vàng', hour: 17.8 },
  { id: 'night', slot: 'night', label: 'Đêm', hour: 22.5 },
];

function formatClockHHMM(hour: number) {
  const hNorm = ((hour % 24) + 24) % 24;
  const hh = Math.floor(hNorm);
  const mm = Math.floor((hNorm - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

const QUICK_REGIONS_QUESTS = [
  { id: 'river_camp', label: 'Bờ Hồ & Nấm', Icon: Flame },
  { id: 'autumn', label: 'Rừng Thu', Icon: Leaf },
  { id: 'snow', label: 'Đỉnh Tuyết', Icon: Mountain },
  { id: 'wetland', label: 'Đầm Hồ', Icon: Waves },
  { id: 'harbor_lighthouse', label: 'Hải Đăng Nam', Icon: Anchor },
  { id: 'dungeon_north', label: 'Hầm Băng Sơn', Icon: Skull },
  { id: 'ruin_meadow', label: 'Đền Cổ Nam', Icon: Sparkles },
  { id: 'snow_altar', label: 'Tế Đàn Tuyết', Icon: Sun },
];

const SETTLEMENT_ICONS: Record<string, typeof Landmark> = {
  city_overview: Compass,
  city_topdown: MapIcon,
  city_street: Home,
  city_rooftops: Mountain,
  world_tree_view: TreePine,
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
  const [playMode, setPlayMode] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('morning');
  const [dayHour, setDayHour] = useState(7.3);
  const [skyAutoCycle, setSkyAutoCycle] = useState(false);
  const [skyRotationDeg, setSkyRotationDeg] = useState(0);
  const [skyExposure, setSkyExposure] = useState(0.79);
  const [hdriNote, setHdriNote] = useState('');
  const [windStrength, setWindStrength] = useState(1.0);
  const [cloudShadowStrength, setCloudShadowStrength] = useState(0.0);
  const [stylizedEnabled, setStylizedEnabled] = useState(true);
  const [nearShadows, setNearShadows] = useState(true);
  const [waterPixelDensity, setWaterPixelDensity] = useState(3.5);
  const [waterPixelAnim, setWaterPixelAnim] = useState(true);
  const [retroPixel, setRetroPixel] = useState(false);
  const [blurPreset, setBlurPreset] = useState<BlurPresetId>('light');
  const [qualityPreset, setQualityPreset] = useState<QualityPresetId>('high');
  const [nearRadius, setNearRadius] = useState(260);
  const [blurStrength, setBlurStrength] = useState(0.3);
  const [farCullRadius, setFarCullRadius] = useState(1200);
  const [contextLost, setContextLost] = useState(false);
  const [showroomStatus, setShowroomStatus] = useState<{
    active: boolean;
    loading: boolean;
    loaded: number;
    total: number;
    failed: number;
  }>({ active: false, loading: false, loaded: 0, total: 34, failed: 0 });
  const [stats, setStats] = useState<ValleyStats>({
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    internalScale: 1.0,
    biomeId: 'meadow',
    biomeName: 'Thung lũng Thảo nguyên',
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const controller = createValleyWorld(container, {
      initialTimeOfDay: 'morning',
      initialSkyExposure: 0.79,
      initialSkyRotationDeg: 0,
      initialWindStrength: 1.0,
      initialWaterPixelDensity: 3.5,
      initialWaterPixelAnim: true,
      initialRetroPixel: false,
      initialMinimapZoom: WORLD_SIZE,
      onStats: (nextStats: ValleyStats) => {
        setStats(nextStats);
        if (nextStats.blurStrength !== undefined) setBlurStrength(nextStats.blurStrength);
        if (nextStats.nearRadius !== undefined) setNearRadius(nextStats.nearRadius);
        if (nextStats.farCullRadius !== undefined) setFarCullRadius(nextStats.farCullRadius);
        if (nextStats.blurPresetId) setBlurPreset(nextStats.blurPresetId);
        if (nextStats.qualityPreset) setQualityPreset(nextStats.qualityPreset);
        if (nextStats.hour !== undefined) setDayHour(nextStats.hour);
      },
      onFlyChange: (flying: boolean) => {
        setFlyMode(flying);
      },
      onPlayModeChange: (playing: boolean) => {
        setPlayMode(playing);
      },
      onContextLost: (lost: boolean) => {
        setContextLost(lost);
      },
      onShowroomStatus: (st: {
        active: boolean;
        loading: boolean;
        loaded: number;
        total: number;
        failed: number;
      }) => {
        setShowroomStatus(st);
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

  // Bind/unbind fullscreen World Map canvas whenever modal opens/closes & toggle DoF blur
  useEffect(() => {
    worldRef.current?.setWorldMapOpen(worldMapOpen);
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

  const handlePlayToggle = () => {
    worldRef.current?.setPlayMode(!playMode);
  };

  const handleTimeChange = (next: TimeOfDay) => {
    setTimeOfDay(next);
    const opt = TIME_OPTIONS.find((o) => o.id === next);
    if (opt) setDayHour(opt.hour);
    worldRef.current?.setTimeOfDay(next);
  };

  const handleDayHourChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setDayHour(val);
    setSkyAutoCycle(false);
    worldRef.current?.setSkyAutoCycle(false);
    worldRef.current?.setDayHour(val);
  };

  const handleSkyAutoCycleToggle = () => {
    setSkyAutoCycle((prev) => {
      const next = !prev;
      worldRef.current?.setSkyAutoCycle(next);
      return next;
    });
  };

  const handleSkyRotationChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setSkyRotationDeg(val);
    worldRef.current?.setSkyRotationDeg(val);
  };

  const handleSkyExposureChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setSkyExposure(val);
    worldRef.current?.setSkyExposure(val);
  };

  const handleUploadHDRI = async (
    slot: 'morning' | 'noon' | 'sunset' | 'night',
    label: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !worldRef.current) return;
    setHdriNote(`Đang nạp ${label}...`);
    const res = await worldRef.current.uploadSkyHDRI(slot, file);
    setHdriNote(res.ok ? `Đã nạp HDRI ${label}` : `Lỗi nạp ${label}`);
    e.target.value = '';
  };

  const handleWindChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = parseFloat(e.target.value);
    setWindStrength(next);
    worldRef.current?.setWindStrength(next);
  };

  const handleCloudShadowChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = parseFloat(e.target.value);
    setCloudShadowStrength(next);
    worldRef.current?.setCloudShadowStrength(next);
  };

  const handleStylizedToggle = () => {
    setStylizedEnabled((prev) => {
      const next = !prev;
      worldRef.current?.setStylizedEnabled(next);
      return next;
    });
  };

  const handleNearShadowsToggle = (enabled: boolean) => {
    setNearShadows(enabled);
    worldRef.current?.setNearShadowsEnabled(enabled);
  };

  const handleWaterPixelDensityChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setWaterPixelDensity(val);
    worldRef.current?.setWaterPixelDensity(val);
  };

  const handleWaterPixelAnimToggle = (pixel8fps: boolean) => {
    setWaterPixelAnim(pixel8fps);
    worldRef.current?.setWaterPixelAnim(pixel8fps);
  };

  const handleResolutionToggle = (retro: boolean) => {
    setRetroPixel(retro);
    worldRef.current?.setRetroPixel(retro);
  };

  const handleBlurPresetChange = (next: BlurPresetId) => {
    setBlurPreset(next);
    const strength = next === 'off' ? 0 : next === 'light' ? 0.42 : 0.85;
    setBlurStrength(strength);
    worldRef.current?.setBlurPreset(next);
  };

  const handleQualityPresetChange = (next: QualityPresetId) => {
    setQualityPreset(next);
    worldRef.current?.setQualityPreset(next);
  };

  const handleNearRadiusChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setNearRadius(val);
    worldRef.current?.setOptimizerParams({ nearRadius: val, midRadius: Math.max(val + 90, 150) });
  };

  const handleBlurStrengthChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setBlurStrength(val);
    const nextPreset: BlurPresetId = val <= 0.02 ? 'off' : val < 0.65 ? 'light' : 'strong';
    setBlurPreset(nextPreset);
    worldRef.current?.setOptimizerParams({ blurStrength: val, blurPresetId: nextPreset });
  };

  const handleFarCullChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setFarCullRadius(val);
    worldRef.current?.setOptimizerParams({ farCullRadius: val });
  };

  const handleRegenerate = () => {
    worldRef.current?.regenerate();
  };

  const handleOpenShowroom = () => {
    worldRef.current?.openKitShowroom(-1);
  };

  return (
    <div
      className="relative w-screen h-screen overflow-hidden"
      data-time={timeOfDay}
      data-biome={stats.biomeId}
      data-retro={retroPixel ? '1' : '0'}
      data-fly={flyMode ? '1' : '0'}
      data-play={playMode ? '1' : '0'}
      data-quality={qualityPreset}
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
            {/* Performance stats: FPS | Draw | Tris | Scale */}
            <div className="grid grid-cols-4 gap-1.5 pb-3 mb-3 border-b border-[var(--panel-border-subtle)]">
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">FPS</div>
                <div
                  className="font-mono-tabular text-[12px] font-medium text-[var(--accent)]"
                  data-testid="stat-fps"
                >
                  {stats.fps}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Draw</div>
                <div
                  className="font-mono-tabular text-[12px] font-medium"
                  data-testid="stat-draws"
                >
                  {stats.drawCalls}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Tris</div>
                <div
                  className="font-mono-tabular text-[12px] font-medium"
                  data-testid="stat-tris"
                >
                  {(stats.triangles / 1000).toFixed(1)}k
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">Scale</div>
                <div
                  className="font-mono-tabular text-[12px] font-medium"
                  data-testid="stat-scale"
                >
                  {(stats.internalScale ?? 1).toFixed(2)}x
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[12px] pb-3 mb-3 border-b border-[var(--panel-border-subtle)]">
              <span className="text-[var(--text-muted)]">Vùng hiện tại</span>
              <span className="font-medium text-[var(--text-main)]">{stats.biomeName}</span>
            </div>

            {/* Time of day lighting selector (3 curated Ghibli presets) */}
            <div className="mb-3.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] text-[var(--text-muted)]">Ánh sáng</span>
                <button
                  type="button"
                  onClick={handleStylizedToggle}
                  aria-pressed={stylizedEnabled}
                  data-testid="toggle-stylized-shader"
                  title="Bật/tắt toàn bộ hệ thống Shader Ghibli / HD-2D để so sánh trực tiếp"
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                    stylizedEnabled
                      ? 'bg-[var(--active-tab)] text-[var(--accent)] border-[var(--panel-border)]'
                      : 'bg-[var(--panel-well)] text-[var(--text-muted)] border-[var(--panel-border-subtle)] hover:text-[var(--text-main)]'
                  }`}
                >
                  Ánh sáng Shader
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[var(--panel-well)]">
                {TIME_OPTIONS.map((opt) => {
                  const active = timeOfDay === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleTimeChange(opt.id)}
                      aria-pressed={active}
                      className={`px-1 py-1.5 rounded-md text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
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

              {/* Sky Day-Night 24h & HDRI Pure Skies Controls */}
              <div className="mt-2.5 space-y-2">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="sky-hour-slider" className="text-[11px] text-[var(--text-muted)]">
                      Giờ trong ngày
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono-tabular text-[11px] text-[var(--accent)]">
                        {formatClockHHMM(dayHour)}
                      </span>
                      <button
                        type="button"
                        onClick={handleSkyAutoCycleToggle}
                        aria-pressed={skyAutoCycle}
                        data-testid="toggle-sky-autocycle"
                        title="Tự chạy chu kỳ Ngày–Đêm liên tục 24h"
                        className={`px-1.5 py-0.5 rounded text-[9px] font-medium border cursor-pointer transition-colors ${
                          skyAutoCycle
                            ? 'bg-[var(--active-tab)] text-[var(--accent)] border-[var(--panel-border)]'
                            : 'bg-[var(--panel-well)] text-[var(--text-muted)] border-[var(--panel-border-subtle)] hover:text-[var(--text-main)]'
                        }`}
                      >
                        {skyAutoCycle ? 'Dừng' : 'Tự chạy'}
                      </button>
                    </div>
                  </div>
                  <input
                    id="sky-hour-slider"
                    type="range"
                    min={0}
                    max={24}
                    step={0.1}
                    value={dayHour}
                    onChange={handleDayHourChange}
                    className="valley-slider"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div title="Xoay ngang bầu trời HDRI để khớp hướng nắng chiếu qua hồ">
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="sky-rot-slider" className="text-[10px] text-[var(--text-muted)]">
                        Xoay Sky
                      </label>
                      <span className="font-mono-tabular text-[10px] text-[var(--accent)]">
                        {Math.round(skyRotationDeg)}°
                      </span>
                    </div>
                    <input
                      id="sky-rot-slider"
                      type="range"
                      min={0}
                      max={360}
                      step={1}
                      value={skyRotationDeg}
                      onChange={handleSkyRotationChange}
                      className="valley-slider"
                    />
                  </div>
                  <div title="Độ sáng tổng thể của bầu trời HDRI">
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="sky-exp-slider" className="text-[10px] text-[var(--text-muted)]">
                        Độ sáng Sky
                      </label>
                      <span className="font-mono-tabular text-[10px] text-[var(--accent)]">
                        {skyExposure.toFixed(2)}
                      </span>
                    </div>
                    <input
                      id="sky-exp-slider"
                      type="range"
                      min={0.3}
                      max={1.8}
                      step={0.02}
                      value={skyExposure}
                      onChange={handleSkyExposureChange}
                      className="valley-slider"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] text-[var(--text-muted)]">Nạp HDRI (.hdr/.exr)</span>
                    {hdriNote && <span className="text-[9px] text-[var(--accent)] truncate max-w-[120px]">{hdriNote}</span>}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {TIME_OPTIONS.map((opt) => (
                      <label
                        key={`hdri-${opt.slot}`}
                        title={`Tải file HDRI từ polyhaven.com/hdris/pure-skies cho mốc ${opt.label}`}
                        className="text-center px-1 py-1 rounded text-[9px] font-medium bg-[var(--panel-well)] hover:bg-[var(--active-tab)] text-[var(--text-muted)] hover:text-[var(--accent)] border border-[var(--panel-border-subtle)] cursor-pointer transition-colors whitespace-nowrap"
                      >
                        {opt.label}
                        <input
                          type="file"
                          accept=".hdr,.exr"
                          onChange={(e) => handleUploadHDRI(opt.slot, opt.label, e)}
                          className="sr-only"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Wind strength slider */}
            <div className="mb-3" title="Điều chỉnh tốc độ gió đồng bộ trên cây, hoa, cờ và mây trôi">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="wind-slider" className="text-[12px] text-[var(--text-muted)]">
                  Sức gió
                </label>
                <span className="font-mono-tabular text-[12px] text-[var(--accent)]">
                  {windStrength.toFixed(1)}
                </span>
              </div>
              <input
                id="wind-slider"
                type="range"
                min={0}
                max={2.0}
                step={0.1}
                value={windStrength}
                onChange={handleWindChange}
                className="valley-slider"
              />
            </div>

            {/* Cloud shadow slider */}
            <div className="mb-3.5" title="Độ đậm của bóng mây trôi qua thung lũng, mái nhà và mặt nước">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="cloud-shadow-slider" className="text-[12px] text-[var(--text-muted)]">
                  Bóng mây
                </label>
                <span className="font-mono-tabular text-[12px] text-[var(--accent)]">
                  {cloudShadowStrength.toFixed(2)}
                </span>
              </div>
              <input
                id="cloud-shadow-slider"
                type="range"
                min={0}
                max={1.0}
                step={0.02}
                value={cloudShadowStrength}
                onChange={handleCloudShadowChange}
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

            {/* Near Texel-Snapped Shadow toggle (1024x1024 PCFShadowMap, +-38m) */}
            <div className="mb-4" title="Bóng đổ sắc nét vùng gần (1024×1024, ±38m, khóa texel chống rung)">
              <div className="text-[12px] text-[var(--text-muted)] mb-2">Bóng nắng gần</div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--panel-well)]">
                <button
                  type="button"
                  onClick={() => handleNearShadowsToggle(false)}
                  aria-pressed={!nearShadows}
                  data-testid="toggle-near-shadow-off"
                  className={`px-2 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                    !nearShadows
                      ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  Tắt
                </button>
                <button
                  type="button"
                  onClick={() => handleNearShadowsToggle(true)}
                  aria-pressed={nearShadows}
                  data-testid="toggle-near-shadow-on"
                  className={`px-2 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                    nearShadows
                      ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  Bật
                </button>
              </div>
            </div>

            {/* HD-2D Pixel Art Water Controls */}
            <div className="mb-4 pt-3 border-t border-[var(--panel-border-subtle)] space-y-2.5">
              <div title="Số ô pixel nước trên mỗi mét thế giới (texel snapping)">
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="water-ppm-slider" className="text-[11px] text-[var(--text-muted)]">
                    Độ mịn Pixel nước
                  </label>
                  <span className="font-mono-tabular text-[11px] text-[var(--accent)]">
                    {waterPixelDensity.toFixed(1)} px/m
                  </span>
                </div>
                <input
                  id="water-ppm-slider"
                  type="range"
                  min={2.0}
                  max={6.0}
                  step={0.1}
                  value={waterPixelDensity}
                  onChange={handleWaterPixelDensityChange}
                  className="valley-slider"
                />
              </div>

              <div>
                <div className="text-[11px] text-[var(--text-muted)] mb-1.5">Nhịp nước</div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--panel-well)]">
                  <button
                    type="button"
                    onClick={() => handleWaterPixelAnimToggle(true)}
                    aria-pressed={waterPixelAnim}
                    data-testid="toggle-water-anim-8fps"
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                      waterPixelAnim
                        ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    Pixel 8fps
                  </button>
                  <button
                    type="button"
                    onClick={() => handleWaterPixelAnimToggle(false)}
                    aria-pressed={!waterPixelAnim}
                    data-testid="toggle-water-anim-60fps"
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                      !waterPixelAnim
                        ? 'bg-[var(--active-tab)] text-[var(--accent)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    Mượt 60fps
                  </button>
                </div>
              </div>
            </div>

            {/* Quality Preset (High / Medium / Low 60FPS) + Active-Zone Culling & HD-2D Blur */}
            <div className="pt-3 mb-4 border-t border-[var(--panel-border-subtle)]">
              <div className="text-[12px] text-[var(--text-muted)] mb-2">Chất Lượng (iGPU)</div>
              <div className="grid grid-cols-3 gap-1 p-1 mb-3 rounded-lg bg-[var(--panel-well)]">
                {([
                  { id: 'high', label: 'High' },
                  { id: 'medium', label: 'Medium' },
                  { id: 'low', label: 'Low 60FPS' },
                ] as const).map((opt) => {
                  const active = qualityPreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleQualityPresetChange(opt.id)}
                      aria-pressed={active}
                      data-testid={`quality-preset-${opt.id}`}
                      className={`px-1 py-1.5 rounded-md text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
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

              <div className="text-[12px] text-[var(--text-muted)] mb-2">Tối Ưu &amp; HD-2D Blur</div>
              <div className="grid grid-cols-3 gap-1 p-1 mb-3 rounded-lg bg-[var(--panel-well)]">
                {([
                  { id: 'off', label: 'Tắt mờ' },
                  { id: 'light', label: 'HD-2D Nhẹ' },
                  { id: 'strong', label: 'HD-2D Mạnh' },
                ] as const).map((opt) => {
                  const active = blurPreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleBlurPresetChange(opt.id)}
                      aria-pressed={active}
                      className={`px-1 py-1.5 rounded-md text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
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

              <div className="space-y-2.5">
                <div title="Bán kính vùng sắc nét quanh tâm nhìn (Vòng 1)">
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="near-radius-slider" className="text-[11px] text-[var(--text-muted)]">
                      Vùng nét (m)
                    </label>
                    <span className="font-mono-tabular text-[11px] text-[var(--accent)]">
                      {Math.round(nearRadius)}m
                    </span>
                  </div>
                  <input
                    id="near-radius-slider"
                    type="range"
                    min={40}
                    max={340}
                    step={5}
                    value={nearRadius}
                    onChange={handleNearRadiusChange}
                    className="valley-slider"
                  />
                </div>

                <div title="Cường độ mờ Tilt-Shift / Depth-of-Field HD-2D">
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="blur-strength-slider" className="text-[11px] text-[var(--text-muted)]">
                      Độ mờ nền
                    </label>
                    <span className="font-mono-tabular text-[11px] text-[var(--accent)]">
                      {blurStrength.toFixed(2)}
                    </span>
                  </div>
                  <input
                    id="blur-strength-slider"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={blurStrength}
                    onChange={handleBlurStrengthChange}
                    className="valley-slider"
                  />
                </div>

                <div title="Tầm cắt GPU cho cây/prop ở xa sau màn mờ">
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="far-cull-slider" className="text-[11px] text-[var(--text-muted)]">
                      Tầm render
                    </label>
                    <span className="font-mono-tabular text-[11px] text-[var(--accent)]">
                      {Math.round(farCullRadius)}m
                    </span>
                  </div>
                  <input
                    id="far-cull-slider"
                    type="range"
                    min={180}
                    max={1200}
                    step={20}
                    value={farCullRadius}
                    onChange={handleFarCullChange}
                    className="valley-slider"
                  />
                </div>
              </div>
            </div>

            {/* Open modular Tudor glTF Showroom */}
            <button
              type="button"
              onClick={handleOpenShowroom}
              data-testid="open-showroom-panel-btn"
              className="w-full mb-2 flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-[12px] font-medium text-[var(--text-main)] bg-[var(--active-tab)] hover:bg-[#234031] border border-[var(--panel-border)] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <Home className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>
                {showroomStatus.loading
                  ? `Đang nạp Showroom (${showroomStatus.loaded}/${showroomStatus.total})`
                  : 'Xem Showroom Nhà'}
              </span>
            </button>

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

      {/* Bottom-right Showroom + Fly toggle badge + quiet navigation hint */}
      <div className="fixed bottom-4 right-4 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={handleOpenShowroom}
          data-testid="showroom-camera-btn"
          title="Nhảy camera tới Showroom 5 đại tổ hợp (?showroom=1)"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
            showroomStatus.active
              ? 'bg-[var(--active-tab)] text-[var(--accent)] border-[var(--accent)]'
              : 'bg-[var(--panel-bg-soft)] text-[var(--text-main)] border-[var(--panel-border)] hover:bg-[var(--active-tab)]'
          }`}
        >
          <Home className="w-3.5 h-3.5" />
          <span>
            {showroomStatus.loading
              ? `Kit ${showroomStatus.loaded}/${showroomStatus.total}`
              : showroomStatus.failed > 0
                ? `Showroom (lỗi ${showroomStatus.failed})`
                : 'Showroom'}
          </span>
        </button>

        <button
          type="button"
          onClick={handlePlayToggle}
          aria-pressed={playMode}
          data-testid="play-mode-btn"
          title="Chơi thử góc nhìn thứ 3 với nhân vật (phím P)"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
            playMode
              ? 'bg-[var(--accent)] text-[var(--accent-text)] border-[var(--accent)]'
              : 'bg-[var(--panel-bg-soft)] text-[var(--text-main)] border-[var(--panel-border)] hover:bg-[var(--active-tab)]'
          }`}
        >
          <User className="w-3.5 h-3.5" />
          <span>{playMode ? 'Đang chơi (P)' : 'P Chơi thử'}</span>
        </button>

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
          {playMode
            ? 'WASD chạy · Space nhảy · Shift nhanh · Kéo chuột xoay'
            : flyMode
              ? 'WASD bay · Space/E lên · Q/C xuống · Shift nhanh'
              : 'P Chơi thử · WASD · Shift nhanh · M Bản đồ'}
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
