import { CANVAS_HEIGHT, CANVAS_WIDTH, canteenArt, canteenBounds, canteenExit, canteenObstacles, canteenPlayerSize, canteenPlayerStart, canteenShops, canteenTables, deskAssets, interactionDistance, obstacles, playerSize, playerSpeed, playerStart, roomBounds, sceneArt, zoneLabels, zones } from './config';
import { getMovement, startInput } from './input';
import type { CanteenShop, GameState, Rect, Zone } from './types';
import { closeModal, goToCanteen } from './ui';
import { playDoor, playFootstep } from './sound';
import { LibraryScene } from './library';
import { bindGame, goTo } from './game';
import { HomeScene } from './homeWalkable';
import { canteenRoom } from './rooms/canteenRoom';
import { handleLibraryEscape } from '../ui/bookshelf';
import type { InteractZone, Item as ShopMenuItem } from '../types';
import { drawAvatar } from './avatar';
import { RingQueue } from '../ds/RingQueue';
import type { AvatarId } from './avatar';

type CanteenCustomer = { id: number; kind: 'bot' | 'player'; avatarId: AvatarId; line: string; speechTimer: number };
type ShopLine = { queue: RingQueue<CanteenCustomer>; customers: CanteenCustomer[]; serviceTimer: number; arrivalTimer: number };
type QueueView = { shop: CanteenShop; customers: CanteenCustomer[] };
type DepartingBot = { customer: CanteenCustomer; shop: CanteenShop; time: number };
type CanteenSeat = { id: string; x: number; y: number; facing: 'left' | 'right'; area: Rect };
const canteenSeats: CanteenSeat[] = [
  { id: 'left-table-seat', x: 263, y: 406, facing: 'left', area: { x: 250, y: 382, w: 64, h: 83 } },
  { id: 'right-table-seat', x: 645, y: 406, facing: 'right', area: { x: 637, y: 382, w: 64, h: 83 } },
];
const botLines = ['Delicious!', 'Quiz first, snack after!', 'I’ll play the next quiz!', 'This smells so good!', 'Snack break!'];
const avatarIds: AvatarId[] = ['sky', 'coral', 'mint', 'violet', 'gold', 'rose'];
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const assetFiles = [
  'classroom.svg', 'bookshelf.svg', 'blackboard.svg', 'canteen.svg', 'desk-upper-left.svg',
  'desk-upper-right.svg', 'desk-lower-left.svg', 'desk-lower-right.svg', 'player.svg',
  'plant-upper-left.svg', 'plant-upper-right.svg', 'canteen-room.svg', 'juice-shop.svg',
  'sandwich-shop.svg', 'cookie-shop.svg', 'canteen-table-left.svg', 'canteen-table-right.svg',
  'canteen-plant-left.svg', 'canteen-plant-right.svg', 'canteen-player-legs.svg',
  'canteen-player-sweater.svg', 'canteen-player-head.svg', 'boy-legs.svg', 'boy-sweater.svg', 'boy-head.svg',
  'juice.svg', 'sandwich.svg', 'cookies.svg',
];
const images = new Map<string, HTMLImageElement>();
let activeZone: Zone | null = null;
let activeCanteenZone: InteractZone | null = null;
let activeShop: CanteenShop | null = null;
let selectedShop: CanteenShop | null = null;
let activeExit = false;
let debugEnabled = false;
let canteenFacing: 'left' | 'right' | 'up' | 'down' = 'down';
let canteenMoving = false;
let canteenWalkTime = 0;

export function initHome(canvas: HTMLCanvasElement, state: GameState, badge: HTMLElement): void {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context is unavailable.');
  let scale = 1;
  const resize = (): void => { scale = Math.min(window.innerWidth / CANVAS_WIDTH, window.innerHeight / CANVAS_HEIGHT); const dpr = window.devicePixelRatio || 1; canvas.style.width = `${CANVAS_WIDTH * scale}px`; canvas.style.height = `${CANVAS_HEIGHT * scale}px`; canvas.width = Math.round(CANVAS_WIDTH * scale * dpr); canvas.height = Math.round(CANVAS_HEIGHT * scale * dpr); context.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0); context.imageSmoothingEnabled = true; };
  resize(); window.addEventListener('resize', resize); let dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`); const watchDpr = (): void => { dprQuery.removeEventListener('change', watchDpr); resize(); dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`); dprQuery.addEventListener('change', watchDpr); }; dprQuery.addEventListener('change', watchDpr);
  bindGame(state);
  let library: LibraryScene | null = null;
  const libraryLabels = document.querySelector<HTMLElement>('#library-labels');
  if (!libraryLabels) throw new Error('Library label layer was not found.');
  let homeScene = new HomeScene(state, badge);
  window.addEventListener('go-library', () => { playDoor(); goTo('library'); library?.dispose(); library = new LibraryScene(state, badge, canvas, libraryLabels); library.debug = debugEnabled; });
  window.addEventListener('go-home', () => { playDoor(); library?.setVisible(false); goTo('home'); });
  window.addEventListener('go-canteen', () => { library?.setVisible(false); goToCanteen(); });
  for (const file of assetFiles) {
    const image = new Image();
    image.src = `${import.meta.env.BASE_URL}assets/${file}`;
    images.set(file, image);
  }
  const player = { x: playerStart.x, y: playerStart.y };
  let lastScene = state.scene;
  let previous = 0;
  const shopLines = new Map<CanteenShop['id'], ShopLine>();
  let departingBots: DepartingBot[] = [];
  let customerId = 0;
  let playerQueued = false;
  let playerAtCounter = false;
  let seatedAt: CanteenSeat | null = null;
  let heldSnack = '';
  let snackEatingElapsed = 0;
  let queueShop = canteenShops.find((shop) => shop.id === 'sandwich') ?? canteenShops[0];
  let menuItems: ShopMenuItem[] = [];
  window.addEventListener('canteen-menu-updated', (event: Event) => {
    const menu = (event as CustomEvent<ShopMenuItem[]>).detail;
    menuItems = Array.isArray(menu) ? menu : [];
  });
  const makeBot = (): CanteenCustomer => {
    const botAvatars = avatarIds.filter((id) => id !== state.avatarId);
    return { id: ++customerId, kind: 'bot', avatarId: botAvatars[Math.floor(Math.random() * botAvatars.length)], line: botLines[Math.floor(Math.random() * botLines.length)], speechTimer: 2 + Math.random() * 4 };
  };
  const getLine = (shop: CanteenShop): ShopLine => {
    let line = shopLines.get(shop.id);
    if (!line) {
      line = { queue: new RingQueue<CanteenCustomer>(6), customers: [], serviceTimer: 0, arrivalTimer: 2 + Math.random() * 2 };
      shopLines.set(shop.id, line);
    }
    return line;
  };
  const announceQueue = (): void => {
    const waiting = canteenShops.reduce((sum, shop) => sum + (shopLines.get(shop.id)?.customers.length ?? 0), 0);
    window.dispatchEvent(new CustomEvent('canteen-queue-update', {
      detail: { waiting, playerQueued, playerAtCounter },
    }));
  };
  const rebuildQueue = (shop: CanteenShop, customers: CanteenCustomer[]): void => {
    const line = getLine(shop);
    line.queue = new RingQueue<CanteenCustomer>(6);
    line.customers = [];
    customers.forEach((customer) => { line.queue.enqueue(customer); line.customers.push(customer); });
    announceQueue();
  };
  const botCount = (): number => [...shopLines.values()].reduce(
    (count, line) => count + line.customers.filter((customer) => customer.kind === 'bot').length,
    departingBots.length,
  );
  const joinQueue = (shop: CanteenShop): void => {
    const line = getLine(shop);
    if (playerQueued || playerAtCounter || seatedAt || line.queue.size >= 6) return;
    queueShop = shop;
    const customer: CanteenCustomer = { id: ++customerId, kind: 'player', avatarId: state.avatarId, line: '', speechTimer: 0 };
    if (line.queue.enqueue(customer)) {
      line.customers.push(customer);
      playerQueued = true;
      canteenFacing = 'up';
      announceQueue();
    }
  };
  const enterCanteen = (): void => {
    shopLines.clear();
    departingBots = [];
    playerQueued = false;
    playerAtCounter = false;
    seatedAt = null;
    queueShop = canteenShops.find((shop) => shop.id === 'sandwich') ?? canteenShops[0];
    const firstCount = 3 + Math.floor(Math.random() * 3);
    const counts = [1, 1, 1];
    for (let extra = 3; extra < firstCount; extra += 1) counts[Math.floor(Math.random() * counts.length)] += 1;
    canteenShops.forEach((shop, shopIndex) => {
      const line = getLine(shop);
      line.queue = new RingQueue<CanteenCustomer>(6);
      line.customers = [];
      line.serviceTimer = 0;
      line.arrivalTimer = 1.8 + Math.random() * 2.6;
      for (let i = 0; i < counts[shopIndex]; i += 1) { const bot = makeBot(); line.queue.enqueue(bot); line.customers.push(bot); }
    });
    announceQueue();
  };
  window.addEventListener('snack-purchased', (event: Event) => {
    heldSnack = (event as CustomEvent<string>).detail || 'Treat';
    // Completing a purchase ends the counter interaction so movement works immediately.
    playerAtCounter = false;
    selectedShop = null;
    window.dispatchEvent(new CustomEvent('shop-selected', { detail: null }));
    announceQueue();
  });
  const draw = (time: number): void => {
    const delta = previous === 0 ? 0 : Math.min((time - previous) / 1000, 0.05);
    previous = time;
    if (!seatedAt || !heldSnack || reduceMotion) {
      snackEatingElapsed = 0;
    } else {
      snackEatingElapsed += delta;
      if (snackEatingElapsed >= 3.3) {
        heldSnack = '';
        snackEatingElapsed = 0;
      }
    }
    if (state.scene !== lastScene) {
      const start = state.scene === 'canteen' ? { x: canteenPlayerStart.x + 86, y: canteenPlayerStart.y } : playerStart;
      player.x = start.x;
      player.y = start.y;
      lastScene = state.scene;
      activeZone = null;
      activeCanteenZone = null;
      activeShop = null;
      selectedShop = null;
      window.dispatchEvent(new CustomEvent('shop-selected', { detail: null }));
      if (state.scene === 'canteen') enterCanteen();
      else { playerQueued = false; playerAtCounter = false; seatedAt = null; announceQueue(); }
    }
    if ((state.scene === 'library' && library) || state.scene === 'home') { const scene = state.scene === 'library' ? library : homeScene; if(scene){context.clearRect(0,0,CANVAS_WIDTH,CANVAS_HEIGHT);scene.update(delta);scene.draw(context);} requestAnimationFrame(draw); return; }
    if (!state.modalOpen && !selectedShop && !playerQueued && !playerAtCounter && (!seatedAt || heldSnack)) {
      const direction = getMovement();
      canteenMoving = direction.x !== 0 || direction.y !== 0;
      if (canteenMoving) {
        canteenWalkTime = reduceMotion ? 0 : canteenWalkTime + delta;
        canteenFacing = Math.abs(direction.x) >= Math.abs(direction.y)
          ? (direction.x < 0 ? 'left' : 'right')
          : (direction.y < 0 ? 'up' : 'down');
        playFootstep();
      } else {
        canteenWalkTime = 0;
      }
      const length = Math.hypot(direction.x, direction.y) || 1;
      const dx = direction.x / length * playerSpeed * delta;
      const dy = direction.y / length * playerSpeed * delta;
      const bounds = state.scene === 'canteen' ? canteenBounds : roomBounds;
      const size = state.scene === 'canteen' ? canteenPlayerSize : playerSize;
      const blockers = state.scene === 'canteen' ? canteenObstacles : obstacles;
      moveAxis(player, dx, 0, bounds, blockers, size);
      moveAxis(player, 0, dy, bounds, blockers, size);
    } else {
      canteenMoving = false;
      canteenWalkTime = 0;
    }
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    if (state.scene === 'canteen') {
      updateCanteenQueue(delta, player);
      const queueViews = canteenShops.map((shop) => ({ shop, customers: getLine(shop).customers }));
      drawCanteen(context, player, state, queueViews, departingBots, playerAtCounter, seatedAt, heldSnack, snackEatingElapsed, queueShop, menuItems, time);
      activeZone = null;
      activeCanteenZone = playerQueued || playerAtCounter ? null : findZone(player, canteenRoom.zones, canteenPlayerSize);
      const zoneId = activeCanteenZone?.id;
      activeShop = zoneId ? canteenShops.find((shop) => shop.id === zoneId) ?? null : null;
      if (!playerQueued && !playerAtCounter && !seatedAt) {
        const tailShop = canteenShops.find((shop) => {
          const tail = getLine(shop).customers.length;
          const tailPosition = queuePosition(shop, tail);
          return nearPoint(player.x + canteenPlayerSize.w / 2, player.y + canteenPlayerSize.h, tailPosition.x, tailPosition.y, 46);
        });
        if (tailShop) {
          const tailPosition = queuePosition(tailShop, getLine(tailShop).customers.length);
          activeCanteenZone = { id: `canteen-queue-tail-${tailShop.id}`, label: `Join ${tailShop.name} line`, x: tailPosition.x - 36, y: tailPosition.y - 26, w: 72, h: 54, onInteract: () => joinQueue(tailShop) };
          activeShop = null;
        } else if (activeShop && activeCanteenZone) {
          activeCanteenZone = { ...activeCanteenZone, label: `Walk to the ${activeShop.name} line end`, onInteract: () => undefined };
        }
      }
      if (!playerQueued && !playerAtCounter && !seatedAt) {
        const seat = canteenSeats.find((candidate) => nearRect(player, canteenPlayerSize, candidate.area));
        if (seat && (!activeCanteenZone || !activeShop)) {
          activeCanteenZone = { id: seat.id, label: `Sit at ${seat.id.startsWith('left') ? 'left' : 'right'} table`, x: seat.area.x, y: seat.area.y, w: seat.area.w, h: seat.area.h, onInteract: () => { seatedAt = seat; snackEatingElapsed = 0; player.x = seat.x; player.y = seat.y; canteenFacing = seat.facing; canteenMoving = false; } };
        }
      }
      drawShopHighlight(context, activeShop);
    } else {
      drawScene(context, player, state);
      activeZone = findZone(player, zones);
      activeCanteenZone = null;
      activeShop = null;
      drawZoneEffects(context, activeZone);
    }
    if (debugEnabled) drawDebug(context, player, state.scene === 'canteen');
    activeExit = state.scene === 'canteen' && activeCanteenZone?.id === 'canteen-exit';
    const nearby = state.scene === 'canteen' ? activeCanteenZone : activeZone;
    badge.classList.toggle('hidden', !nearby || state.modalOpen);
    badge.replaceChildren();
    if (nearby) {
      const key = document.createElement('span');
      key.className = 'rounded-md bg-[#fff7d7] px-2 py-1 font-bold text-[#826018]';
      key.textContent = 'Press E';
      const text = document.createElement('span');
      text.textContent = nearby.label;
      badge.append(key, text);
    }
    requestAnimationFrame(draw);
  };
  startInput(
    () => {
      if (state.scene === 'library' && library?.seated) { closeModal(); library.interact(); return; }
      if (state.modalOpen) return;
      if (state.scene === 'home') {
        homeScene.interact();
      } else if (state.scene === 'library') {
        library?.interact();
      } else if (state.scene === 'canteen') {
        if (playerQueued || playerAtCounter || selectedShop) return;
        if (seatedAt) { seatedAt = null; snackEatingElapsed = 0; return; }
        if (!activeShop) activeCanteenZone?.onInteract();
      }
    },
    () => {
      if (state.scene === 'library') {
        if (library?.seated) { if (state.modalOpen) closeModal(); library.escape(); }
        else if (!handleLibraryEscape() && state.modalOpen) closeModal();
      } else if (state.modalOpen) closeModal();
      else if (state.scene === 'canteen' && playerQueued) {
        rebuildQueue(queueShop, getLine(queueShop).customers.filter((customer) => customer.kind !== 'player'));
        playerQueued = false;
        canteenFacing = 'down';
        announceQueue();
      } else if (state.scene === 'canteen' && (playerAtCounter || seatedAt)) {
        if (playerAtCounter) { playerAtCounter = false; selectedShop = null; window.dispatchEvent(new CustomEvent('shop-selected', { detail: null })); }
        if (seatedAt) { seatedAt = null; snackEatingElapsed = 0; }
        canteenFacing = 'down';
      }
      else if (selectedShop) {
        selectedShop = null;
        window.dispatchEvent(new CustomEvent('shop-selected', { detail: null }));
      }
    },
    () => { debugEnabled = !debugEnabled; if (state.scene === 'library' && library) library.debug = debugEnabled; },
  );
  requestAnimationFrame(draw);

  function updateCanteenQueue(delta: number, player: { x: number; y: number }): void {
    canteenShops.forEach((shop) => {
      const line = getLine(shop);
      line.arrivalTimer -= delta;
      if (line.arrivalTimer <= 0) {
        const isPlayerLine = shop.id === queueShop.id && (playerQueued || playerAtCounter);
        const botCapacity = isPlayerLine && playerQueued ? 6 : 5;
        if (botCount() < 5 && line.queue.size < botCapacity) {
          const bot = makeBot();
          if (line.queue.enqueue(bot)) { line.customers.push(bot); announceQueue(); }
        }
        line.arrivalTimer = 1.8 + Math.random() * 2.6;
      }
      line.customers.forEach((customer) => {
        if (customer.kind === 'bot') {
          customer.speechTimer -= delta;
          if (customer.speechTimer <= 0) { customer.line = botLines[Math.floor(Math.random() * botLines.length)]; customer.speechTimer = 2.5 + Math.random() * 4; }
        }
      });
    });

    const activeLine = getLine(queueShop);
    if (playerQueued || playerAtCounter) activeLine.serviceTimer += delta;
    if ((playerQueued || playerAtCounter) && activeLine.serviceTimer >= 1.2) {
      activeLine.serviceTimer %= 1.2;
      const served = activeLine.queue.dequeue();
      if (served) {
        activeLine.customers.shift();
        if (served.kind === 'player') {
          playerQueued = false;
          playerAtCounter = true;
          player.x = queuePosition(queueShop, 0).x - canteenPlayerSize.w / 2;
          player.y = queuePosition(queueShop, 0).y - canteenPlayerSize.h + 4;
          canteenFacing = 'up';
          selectedShop = queueShop;
          window.dispatchEvent(new CustomEvent('shop-selected', { detail: queueShop }));
        } else if (!reduceMotion) departingBots.push({ customer: served, shop: queueShop, time: 0 });
        announceQueue();
      }
    }
    departingBots = departingBots.filter((bot) => { bot.time += delta; return bot.time < 1.25; });
    activeLine.customers.forEach((customer, index) => {
      if (customer.kind === 'player') {
        const target = queuePosition(queueShop, index);
        const tx = target.x - canteenPlayerSize.w / 2;
        const ty = target.y - canteenPlayerSize.h + 4;
        if (reduceMotion) { player.x = tx; player.y = ty; }
        else { player.x += (tx - player.x) * Math.min(1, delta * 5); player.y += (ty - player.y) * Math.min(1, delta * 5); }
      }
    });
    if (playerAtCounter) {
      const front = queuePosition(queueShop, 0);
      const tx = front.x - canteenPlayerSize.w / 2;
      const ty = front.y - canteenPlayerSize.h + 4;
      if (reduceMotion) { player.x = tx; player.y = ty; }
      else { player.x += (tx - player.x) * Math.min(1, delta * 5); player.y += (ty - player.y) * Math.min(1, delta * 5); }
    }
  }

  function queuePosition(shop: CanteenShop, index: number): { x: number; y: number } {
    const lanes: Record<CanteenShop['id'], number> = { juice: 286, sandwich: 480, cookies: 674 };
    return { x: lanes[shop.id], y: 334 + index * 38 };
  }
}

function nearPoint(x: number, y: number, targetX: number, targetY: number, radius: number): boolean { return Math.hypot(x - targetX, y - targetY) <= radius; }
function nearRect(player: { x: number; y: number }, size: { w: number; h: number }, rect: Rect): boolean {
  return Math.hypot(player.x + size.w / 2 - (rect.x + rect.w / 2), player.y + size.h / 2 - (rect.y + rect.h / 2)) <= 60;
}

function moveAxis(player: { x: number; y: number }, dx: number, dy: number, bounds: Rect, blockers: Rect[], size: { w: number; h: number }): void {
  const next = { x: player.x + dx, y: player.y + dy, ...size };
  if (next.x < bounds.x || next.y < bounds.y || next.x + next.w > bounds.x + bounds.w || next.y + next.h > bounds.y + bounds.h) return;
  if (blockers.some((obstacle) => intersects(next, obstacle))) return;
  player.x += dx;
  player.y += dy;
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function findZone<T extends Rect & { id: string; label: string }>(
  player: { x: number; y: number },
  list: readonly T[],
  size: { w: number; h: number } = playerSize,
): T | null {
  const center = { x: player.x + size.w / 2, y: player.y + size.h / 2 };
  let closest: T | null = null;
  let closestDistance = Number.POSITIVE_INFINITY;
  for (const zone of list) {
    const px = Math.max(zone.x, Math.min(center.x, zone.x + zone.w));
    const py = Math.max(zone.y, Math.min(center.y, zone.y + zone.h));
    const distance = Math.hypot(center.x - px, center.y - py);
    const body = { x: player.x, y: player.y, w: size.w, h: size.h };
    if ((intersects(body, zone) || distance <= interactionDistance) && distance < closestDistance) {
      closest = zone;
      closestDistance = distance;
    }
  }
  return closest;
}

function drawImage(context: CanvasRenderingContext2D, file: string, rect: Rect): void {
  const image = images.get(file);
  if (image?.complete && image.naturalWidth > 0) context.drawImage(image, rect.x, rect.y, rect.w, rect.h);
}

function drawScene(context: CanvasRenderingContext2D, player: { x: number; y: number }, state: GameState): void {
  drawImage(context, 'classroom.svg', sceneArt.room);
  zones.forEach((zone) => drawImage(context, `${zone.id === 'door' ? 'canteen' : zone.id}.svg`, zone));
  drawImage(context, 'plant-upper-left.svg', sceneArt.plantUpperLeft);
  drawImage(context, 'plant-upper-right.svg', sceneArt.plantUpperRight);
  obstacles.forEach((obstacle, index) => drawImage(context, deskAssets[index], obstacle));
  drawAvatar(context, state.avatarId, 'down', player.x, player.y, playerSize.w, playerSize.h);
  drawZoneLabels(context);
}

function drawCanteen(context: CanvasRenderingContext2D, player: { x: number; y: number }, state: GameState, lines: QueueView[], departing: DepartingBot[], playerAtCounter: boolean, seatedAt: CanteenSeat | null, heldSnack: string, snackEatingElapsed: number, queueShop: CanteenShop, menuItems: ShopMenuItem[], animationTime: number): void {
  drawImage(context, 'canteen-room.svg', canteenArt.room);
  canteenShops.forEach((shop) => drawImage(context, `${shop.id === 'juice' ? 'juice' : shop.id === 'sandwich' ? 'sandwich' : 'cookie'}-shop.svg`, shop));
  canteenShops.forEach((shop) => drawCounterActivity(context, shop, animationTime));
  drawImage(context, 'canteen-plant-left.svg', canteenArt.plantLeft);
  drawImage(context, 'canteen-plant-right.svg', canteenArt.plantRight);
  drawImage(context, 'canteen-table-left.svg', canteenTables[0]);
  drawImage(context, 'canteen-table-right.svg', canteenTables[1]);
  canteenSeats.forEach((seat) => drawCanteenSeat(context, seat));
  drawCanteenExit(context, activeExit);
  lines.forEach(({ shop, customers }) => {
    customers.forEach((customer, index) => {
      const customerIndex = index + (playerAtCounter && queueShop.id === shop.id ? 1 : 0);
      const slot = queuePositionForShop(shop, customerIndex);
      if (customer.kind === 'bot') {
        drawAvatar(context, customer.avatarId, 'down', slot.x - 19, slot.y - 46, 38, 48);
        drawSpeechBubble(context, customer.line, slot.x, slot.y - 55);
      }
    });
  });
  departing.forEach(({ customer, shop, time }) => {
    context.save();
    context.globalAlpha = Math.max(0, 1 - time / 1.25);
    const laneX = queuePositionForShop(shop, 0).x;
    const direction = laneX < 400 ? -1 : 1;
    const slotX = laneX + (reduceMotion ? 0 : time * 115 * direction);
    drawAvatar(context, customer.avatarId, 'right', slotX - 19, 288, 38, 48, { moving: !reduceMotion, time });
    context.restore();
  });
  drawCanteenPlayer(context, player, state, Boolean(seatedAt), heldSnack, snackEatingElapsed);
  for (const shop of canteenShops) {
    drawCanteenLabel(context, shop.name, serverPriceLabel(shop, menuItems), shop.x + shop.w / 2);
  }
}

function queuePositionForShop(shop: CanteenShop, index: number): { x: number; y: number } {
  const lanes: Record<CanteenShop['id'], number> = { juice: 286, sandwich: 480, cookies: 674 };
  return { x: lanes[shop.id], y: 334 + index * 38 };
}

function serverPriceLabel(shop: CanteenShop, items: ShopMenuItem[]): string {
  const patterns: Record<CanteenShop['id'], RegExp> = {
    juice: /juice|drink/i,
    sandwich: /sandwich|lunch/i,
    cookies: /cookie|snack|cake/i,
  };
  const item = items.filter((candidate) => patterns[shop.id].test(candidate.name)).sort((a, b) => a.cost - b.cost)[0];
  return item ? `${item.cost} points` : items.length ? `From ${Math.min(...items.map((candidate) => candidate.cost))} points` : 'Sign in for prices';
}

function drawCanteenLabel(context: CanvasRenderingContext2D, title: string, price: string, centerX: number): void {
  const pill = (x: number, y: number, w: number, text: string, color: string, font: string): void => {
    context.save();
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.roundRect(x, y, w, 34, 9);
    context.fill();
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = color;
    context.font = font;
    context.fillText(text, centerX, y + 17);
    context.restore();
  };
  pill(centerX - 90, 104, 180, title, '#172b45', '600 15px Inter, ui-sans-serif, system-ui, sans-serif');
  pill(centerX - 82, 217, 164, price, '#826018', '700 14px Inter, ui-sans-serif, system-ui, sans-serif');
}

function drawCounterActivity(context: CanvasRenderingContext2D, shop: CanteenShop, time: number): void {
  const phase = reduceMotion ? 0 : Math.sin(time / 185);
  const center = shop.x + shop.w / 2;
  const counterY = shop.y + 139;
  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = '#40586b';
  context.lineWidth = 3;
  if (shop.id === 'juice') {
    // A glass and straw sit in front of the vendor while they stir the juice.
    const cupX = center + 37;
    const cupY = counterY - 5;
    context.fillStyle = '#fff8e8';
    context.beginPath(); context.roundRect(cupX - 8, cupY - 15, 16, 19, 3); context.fill(); context.stroke();
    context.fillStyle = '#f4a948';
    context.fillRect(cupX - 6, cupY - 7, 12, 9);
    context.strokeStyle = '#e08437'; context.lineWidth = 2;
    context.beginPath(); context.moveTo(cupX + 2, cupY - 11); context.lineTo(cupX + 6, cupY - 23); context.stroke();
    const handX = center + 3 + phase * 7;
    context.strokeStyle = '#a9cdb9'; context.lineWidth = 6;
    context.beginPath(); context.moveTo(center - 24, counterY - 5); context.lineTo(handX, counterY - 12 - Math.abs(phase) * 4); context.stroke();
    context.fillStyle = '#f3c5a4'; context.beginPath(); context.arc(handX, counterY - 12 - Math.abs(phase) * 4, 5, 0, Math.PI * 2); context.fill();
    context.strokeStyle = '#40586b'; context.lineWidth = 1.5;
    context.beginPath(); context.moveTo(handX, counterY - 12); context.lineTo(cupX, cupY - 16); context.stroke();
  } else if (shop.id === 'sandwich') {
    // The vendor chops a sandwich on the board with a rhythmic knife stroke.
    const boardY = counterY - 6;
    context.fillStyle = '#c3d9cc';
    context.beginPath(); context.roundRect(center - 33, boardY - 5, 66, 11, 4); context.fill(); context.stroke();
    context.fillStyle = '#e7bc7d';
    context.beginPath(); context.moveTo(center - 22, boardY - 7); context.lineTo(center, boardY - 21); context.lineTo(center + 22, boardY - 7); context.closePath(); context.fill(); context.stroke();
    const bladeY = boardY - 18 + (phase > 0 ? phase * 5 : 0);
    context.strokeStyle = '#a9cdb9'; context.lineWidth = 6;
    context.beginPath(); context.moveTo(center - 27, counterY - 2); context.lineTo(center - 7, boardY - 10); context.stroke();
    context.fillStyle = '#f3c5a4'; context.beginPath(); context.arc(center - 7, boardY - 10, 5, 0, Math.PI * 2); context.fill();
    context.strokeStyle = '#8b98a1'; context.lineWidth = 3;
    context.beginPath(); context.moveTo(center + 25, counterY - 18); context.lineTo(center + 9, bladeY); context.stroke();
    context.strokeStyle = '#40586b'; context.lineWidth = 1;
    context.beginPath(); context.moveTo(center + 9, bladeY); context.lineTo(center + 4, boardY - 7); context.stroke();
  } else {
    // The cookie vendor lifts a cookie from the tray and sets it on the serving plate.
    const cookieX = center + 34 + phase * 5;
    const cookieY = counterY - 10 - Math.max(0, phase) * 8;
    context.fillStyle = '#f2d9a2';
    context.beginPath(); context.ellipse(center + 32, counterY - 2, 18, 5, 0, 0, Math.PI * 2); context.fill(); context.stroke();
    context.fillStyle = '#d9a56f';
    context.beginPath(); context.arc(cookieX, cookieY, 6, 0, Math.PI * 2); context.fill(); context.stroke();
    context.strokeStyle = '#b6cde0'; context.lineWidth = 6;
    context.beginPath(); context.moveTo(center - 23, counterY - 5); context.lineTo(cookieX - 5, cookieY); context.stroke();
    context.fillStyle = '#f0c2a2'; context.beginPath(); context.arc(cookieX - 4, cookieY, 5, 0, Math.PI * 2); context.fill();
  }
  context.restore();
}

function drawCanteenPlayer(context: CanvasRenderingContext2D, player: { x: number; y: number }, state: GameState, seated: boolean, heldSnack: string, snackEatingElapsed: number): void {
  const facing = canteenFacing === 'left' ? 'left' : canteenFacing === 'right' ? 'right' : canteenFacing === 'up' ? 'up' : 'down';
  const eating = seated && Boolean(heldSnack) && snackEatingElapsed > 0;
  const chewBob = eating ? Math.sin(snackEatingElapsed * Math.PI * 6) * 1.5 : 0;
  drawAvatar(context, state.avatarId, facing, player.x, player.y + chewBob, canteenPlayerSize.w, canteenPlayerSize.h, { moving: canteenMoving && !reduceMotion, time: canteenWalkTime, seated });
  if (heldSnack) {
    context.save();
    context.font = '20px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const snackAsset = /juice|drink/i.test(heldSnack)
      ? 'juice.svg'
      : /sandwich|lunch|meal/i.test(heldSnack)
        ? 'sandwich.svg'
        : /cookie|biscuit|snack|cake/i.test(heldSnack)
          ? 'cookies.svg'
          : null;
    const snackImage = snackAsset ? images.get(snackAsset) : undefined;
    const handX = player.x + (facing === 'left' ? 6 : canteenPlayerSize.w - 29);
    const handY = player.y + 42;
    const bitePhase = (snackEatingElapsed % 1.1) / 1.1;
    const biteProgress = eating ? Math.max(0, 1 - Math.abs(bitePhase - 0.57) / 0.2) : 0;
    const mouthX = player.x + (facing === 'left' ? 10 : canteenPlayerSize.w - 10);
    const mouthY = player.y + 16;
    const snackX = handX + (mouthX - handX) * biteProgress;
    const snackY = handY + (mouthY - handY) * biteProgress;
    // A small paper sleeve/napkin makes the snack read as carried in a hand.
    if (!eating || biteProgress < 0.8) {
      context.fillStyle = '#fff4d8';
      context.strokeStyle = '#9b7953';
      context.lineWidth = 1.4;
      context.beginPath();
      context.roundRect(handX - 3, handY + 12, 27, 10, 3);
      context.fill();
      context.stroke();
    }
    if (snackImage?.complete && snackImage.naturalWidth > 0) {
      context.drawImage(snackImage, snackX, snackY, 20, 24);
    } else {
      context.fillText(heldSnack, snackX + 10, snackY + 12);
    }
    if (eating && biteProgress > 0.8) drawSpeechBubble(context, 'Yum!', player.x + canteenPlayerSize.w / 2, player.y - 10);
    context.restore();
  }
  context.save();
  context.fillStyle = '#172b45';
  context.font = '600 12px Inter, ui-sans-serif, system-ui, sans-serif';
  context.textAlign = 'center';
  context.fillText(state.displayName, player.x + canteenPlayerSize.w / 2, player.y + canteenPlayerSize.h + 12);
  context.restore();
}

function drawSpeechBubble(context: CanvasRenderingContext2D, text: string, centerX: number, y: number): void {
  context.save();
  context.font = '700 10px Inter, ui-sans-serif, system-ui, sans-serif';
  const width = Math.min(118, context.measureText(text).width + 18);
  const left = centerX - width / 2;
  context.fillStyle = '#fffdf6';
  context.strokeStyle = '#d8c89f';
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(left, y - 20, width, 22, 8);
  context.fill();
  context.stroke();
  context.beginPath();
  context.moveTo(centerX - 4, y + 2);
  context.lineTo(centerX, y + 7);
  context.lineTo(centerX + 4, y + 2);
  context.fill();
  context.fillStyle = '#5d4b2a';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, centerX, y - 9, width - 12);
  context.restore();
}

function drawCanteenSeat(context: CanvasRenderingContext2D, seat: CanteenSeat): void {
  context.save();
  context.fillStyle = '#8c6847';
  context.strokeStyle = '#644a35';
  context.lineWidth = 2;
  context.beginPath();
  context.roundRect(seat.x + 8, seat.y + 43, 36, 10, 4);
  context.fill(); context.stroke();
  context.fillStyle = '#d7b88c';
  context.beginPath();
  context.roundRect(seat.x + 9, seat.y + 32, 34, 14, 4);
  context.fill(); context.stroke();
  context.restore();
}

function drawCanteenExit(context: CanvasRenderingContext2D, highlighted: boolean): void {
  const { x, y, w, h } = canteenExit.door;
  context.save();
  context.fillStyle = '#435c72';
  context.beginPath();
  context.roundRect(x - 4, y - 5, w + 8, h + 7, 8);
  context.fill();
  context.fillStyle = '#b4cfdc';
  context.beginPath();
  context.roundRect(x, y, w, h, 5);
  context.fill();
  context.fillStyle = '#f7fafc';
  context.fillRect(x + 7, y + 6, w - 14, h - 6);
  context.fillStyle = '#826018';
  context.beginPath();
  context.arc(x + w - 14, y + h / 2, 2.5, 0, Math.PI * 2);
  context.fill();
  context.font = '700 11px Inter, ui-sans-serif, system-ui, sans-serif';
  context.textAlign = 'center';
  context.fillStyle = '#172b45';
  context.fillText('CLASSROOM', x + w / 2, y - 9);
  if (highlighted) {
    context.setLineDash([5, 4]);
    context.lineWidth = 2;
    context.strokeStyle = '#3375cb';
    context.strokeRect(canteenExit.interaction.x, canteenExit.interaction.y, canteenExit.interaction.w, canteenExit.interaction.h);
  }
  context.restore();
}

function drawShopHighlight(context: CanvasRenderingContext2D, shop: CanteenShop | null): void {
  if (!shop) return;
  context.save();
  context.fillStyle = `${shop.color}18`;
  context.strokeStyle = shop.color;
  context.lineWidth = 3;
  context.setLineDash([8, 5]);
  context.fillRect(shop.interaction.x, shop.interaction.y, shop.interaction.w, shop.interaction.h);
  context.strokeRect(shop.interaction.x, shop.interaction.y, shop.interaction.w, shop.interaction.h);
  context.restore();
}

function drawZoneLabels(context: CanvasRenderingContext2D): void {
  for (const tag of zoneLabels) {
    context.save();
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.roundRect(tag.x, tag.y, tag.w, tag.h, 9);
    context.fill();
    context.fillStyle = tag.color;
    context.font = '600 16px Inter, ui-sans-serif, system-ui, sans-serif';
    context.textBaseline = 'middle';
    context.fillText(`${tag.number}  ${tag.label}`, tag.x + 14, tag.y + tag.h / 2);
    context.restore();
  }
}

function drawZoneEffects(context: CanvasRenderingContext2D, zone: Zone | null): void {
  if (!zone) return;
  context.save();
  context.fillStyle = `${zone.color}30`;
  context.strokeStyle = zone.color;
  context.lineWidth = 3;
  context.setLineDash([8, 5]);
  context.fillRect(zone.x, zone.y, zone.w, zone.h);
  context.strokeRect(zone.x, zone.y, zone.w, zone.h);
  context.restore();
}

function drawDebug(context: CanvasRenderingContext2D, player: { x: number; y: number }, canteen: boolean): void {
  const blockers = canteen ? canteenObstacles : obstacles;
  const currentZones: ReadonlyArray<Rect & { debugLabel?: string }> = canteen ? canteenRoom.zones : zones;
  const size = canteen ? canteenPlayerSize : playerSize;
  context.save();
  context.lineWidth = 2;
  context.strokeStyle = '#ef4444';
  for (const obstacle of blockers) context.strokeRect(obstacle.x, obstacle.y, obstacle.w, obstacle.h);
  context.strokeStyle = '#2563eb';
  for (const zone of currentZones) {
    context.strokeRect(zone.x, zone.y, zone.w, zone.h);
    if (zone.debugLabel) {
      context.font = '11px ui-monospace, monospace';
      const labelWidth = context.measureText(zone.debugLabel).width + 8;
      context.fillStyle = '#ffffff';
      context.fillRect(zone.x, zone.y - 14, labelWidth, 13);
      context.fillStyle = '#172b45';
      context.fillText(zone.debugLabel, zone.x + 4, zone.y - 4);
    }
  }
  context.strokeStyle = '#111827';
  context.strokeRect(player.x, player.y, size.w, size.h);
  context.restore();
}
