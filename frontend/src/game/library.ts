import { WalkableScene } from './walkableScene';
import { libraryRoom } from './rooms/libraryRoom';
import { closeLibraryPlayground, closeStudyPanel, createLibrarySearch, openLibrarySuggestion, openStudyPanel, openTopicExplorer } from '../ui/bookshelf';
import { topicBySlug, topicProgress } from '../data/libraryData';
import { SHORT_TITLES, TOPIC_COLORS, type TopicSlug } from '../data/topicMeta';
import type { GameState } from './types';
import type { InteractZone } from '../types';
import { preloadPython } from '../runner/pyRunner';

type ShelfLabel = { zone: InteractZone; element: HTMLDivElement; progress: HTMLSpanElement };
type LaptopHotspot = { x: number; y: number; w: number; h: number; button: HTMLButtonElement };

const DESK_LAPTOPS: ReadonlyArray<{ seatId: string; x: number; y: number; w: number; h: number }> = [
  { seatId: 'seat-1', x: 218, y: 234, w: 52, h: 42 },
  { seatId: 'seat-3', x: 454, y: 234, w: 52, h: 42 },
  { seatId: 'seat-5', x: 690, y: 234, w: 52, h: 42 },
];

export class LibraryScene extends WalkableScene {
  private readonly labels: ShelfLabel[];
  private readonly laptops: LaptopHotspot[];
  private readonly searchContainer: HTMLDivElement;
  private readonly searchElement: HTMLElement;
  private readonly refreshVisibleLabels = (): void => {
    if (!this.labelLayer.classList.contains('hidden')) this.renderLabels();
  };
  private readonly handleSceneChange = (): void => {
    if (this.state.scene !== 'library') closeLibraryPlayground();
  };

  constructor(
    state: GameState,
    badge: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly labelLayer: HTMLElement,
  ) {
    super(libraryRoom, state, badge, openStudyPanel, closeStudyPanel);
    preloadPython();
    window.addEventListener('game-scene-change', this.handleSceneChange);
    this.searchContainer = document.createElement('div');
    this.searchContainer.className = 'pointer-events-auto absolute left-1/2 top-4 z-10 flex -translate-x-1/2 flex-col items-center gap-2';
    const searchToggle = document.createElement('button');
    searchToggle.type = 'button';
    searchToggle.className = 'rounded-full border border-[#dfe6ee] bg-white/95 px-4 py-1.5 text-xs font-semibold text-[#172b45] shadow-sm hover:bg-[#eaf2ff] sm:text-sm';
    searchToggle.textContent = 'Search library';
    searchToggle.setAttribute('aria-expanded', 'false');
    this.searchElement = createLibrarySearch(openLibrarySuggestion);
    this.searchElement.classList.add('hidden');
    searchToggle.addEventListener('click', () => {
      const opening = this.searchElement.classList.contains('hidden');
      this.searchElement.classList.toggle('hidden', !opening);
      searchToggle.setAttribute('aria-expanded', String(opening));
      if (opening) this.searchElement.querySelector<HTMLInputElement>('input')?.focus();
    });
    this.searchContainer.append(searchToggle, this.searchElement);
    labelLayer.append(this.searchContainer);
    this.labels = libraryRoom.zones.flatMap((zone) => {
      const slug = zone.debugLabel;
      if (!slug) return [];
      const topic = topicBySlug(slug);
      if (!topic) return [];

      const pill = document.createElement('div');
      pill.className = 'absolute flex -translate-x-1/2 items-center justify-center gap-1 whitespace-nowrap rounded-full border border-[#dfe6ee] bg-white/95 px-2 py-1 text-[10px] font-semibold leading-none text-[#172b45] shadow-sm sm:text-[11px]';
      pill.setAttribute('aria-label', topic.title);
      pill.style.boxSizing = 'border-box';
      pill.style.height = '24px';

      const dot = document.createElement('span');
      dot.className = 'size-1.5 shrink-0 rounded-full';
      dot.style.backgroundColor = TOPIC_COLORS[slug as TopicSlug];
      const title = document.createElement('span');
      title.className = 'whitespace-nowrap';
      title.textContent = SHORT_TITLES[slug as TopicSlug] ?? topic.title;
      const progress = document.createElement('span');
      progress.className = 'shrink-0 text-[9px] text-[#61738b] sm:text-[10px]';
      pill.append(dot, title, progress);
      labelLayer.append(pill);
      return [{ zone, element: pill, progress }];
    });
    window.addEventListener('resize', this.refreshVisibleLabels);
    window.addEventListener('library-progress-updated', this.refreshVisibleLabels);
    this.laptops = DESK_LAPTOPS.map((spot) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pointer-events-auto absolute cursor-pointer rounded-md bg-transparent hover:ring-2 hover:ring-[#3375cb] focus:outline-none focus:ring-2 focus:ring-[#3375cb]';
      btn.setAttribute('aria-label', 'Explore topics on laptop');
      btn.title = 'Explore topics';
      btn.addEventListener('click', () => openTopicExplorer());
      labelLayer.append(btn);
      return { ...spot, button: btn };
    });
  }

  setVisible(visible: boolean): void {
    const currentlyVisible = !this.labelLayer.classList.contains('hidden');
    if (currentlyVisible === visible) return;
    this.labelLayer.classList.toggle('hidden', !visible);
    if (visible) this.renderLabels();
  }

  dispose(): void {
    window.removeEventListener('game-scene-change', this.handleSceneChange);
    window.removeEventListener('resize', this.refreshVisibleLabels);
    window.removeEventListener('library-progress-updated', this.refreshVisibleLabels);
    this.setVisible(false);
    this.searchContainer.remove();
    for (const label of this.labels) label.element.remove();
    for (const laptop of this.laptops) laptop.button.remove();
  }

  protected override drawUnderPlayer(ctx: CanvasRenderingContext2D): void {
    for (const spot of DESK_LAPTOPS) {
      const { x, y, w, h } = spot;
      ctx.save();
      // Large desktop monitor bezel
      ctx.fillStyle = '#172b45';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h - 10, 5);
      ctx.fill();
      // Bright screen
      ctx.fillStyle = '#eaf2ff';
      ctx.beginPath();
      ctx.roundRect(x + 3.5, y + 3.5, w - 7, h - 17, 3);
      ctx.fill();
      // Search icon (magnifying glass) centered on screen
      const cx = x + w / 2 - 2;
      const cy = y + (h - 10) / 2 - 1;
      ctx.strokeStyle = '#3375cb';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + 4, cy + 4);
      ctx.lineTo(cx + 8.5, cy + 8.5);
      ctx.stroke();
      // Monitor stand & keyboard
      ctx.fillStyle = '#475569';
      ctx.fillRect(x + w / 2 - 4, y + h - 10, 8, 5);
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.roundRect(x + 8, y + h - 5, w - 16, 4, 2);
      ctx.fill();
      ctx.restore();
    }
    for (const zone of libraryRoom.zones) {
      if (!zone.id.startsWith('door-')) continue;
      const { x, y, w, h, label } = zone;
      const knob = zone.id === 'door-quiz' ? '#3375cb' : '#826018';
      const frame = zone.id === 'door-quiz' ? '#2865b2' : '#435c72';
      ctx.save();
      ctx.fillStyle = frame;
      ctx.beginPath();
      ctx.roundRect(x - 4, y - 5, w + 8, h + 7, 8);
      ctx.fill();
      ctx.fillStyle = zone.id === 'door-quiz' ? '#cfe0f8' : '#b4cfdc';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.fill();
      ctx.fillStyle = zone.id === 'door-quiz' ? '#eaf2ff' : '#f7fafc';
      ctx.fillRect(x + 7, y + 6, w - 14, h - 6);
      ctx.fillStyle = knob;
      ctx.beginPath();
      ctx.arc(x + w - 14, y + h / 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '700 11px Inter, ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = zone.id === 'door-quiz' ? '#3375cb' : '#172b45';
      ctx.fillText(label.toUpperCase(), x + w / 2, y - 9);
      ctx.restore();
    }
  }

  override update(dt: number): void {
    super.update(dt);
    this.setVisible(this.state.scene === 'library');
  }

  private renderLabels(): void {
    const canvasRect = this.canvas.getBoundingClientRect();
    const layerRect = this.labelLayer.getBoundingClientRect();
    const scale = Math.min(canvasRect.width / 960, canvasRect.height / 540);
    for (const label of this.labels) {
      const { zone } = label;
      const topicSlug = zone.debugLabel ?? '';
      const shelfHeight = zone.h - 30;
      label.element.style.left = `${canvasRect.left - layerRect.left + (zone.x + zone.w / 2) * scale}px`;
      label.element.style.top = `${canvasRect.top - layerRect.top + (zone.y + shelfHeight + 2) * scale}px`;
      label.element.style.minWidth = `${zone.w * scale}px`;
      const data = topicProgress(topicSlug);
      label.progress.textContent = `${data.read}/${data.total}`;
    }
    for (const laptop of this.laptops) {
      laptop.button.style.left = `${canvasRect.left - layerRect.left + laptop.x * scale}px`;
      laptop.button.style.top = `${canvasRect.top - layerRect.top + laptop.y * scale}px`;
      laptop.button.style.width = `${laptop.w * scale}px`;
      laptop.button.style.height = `${laptop.h * scale}px`;
    }
  }
}
