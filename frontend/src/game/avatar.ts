export const AVATARS = [
  { id: 'sky', label: 'Sky', shirt: '#7599cb', hair: '#314455' },
  { id: 'coral', label: 'Coral', shirt: '#e58478', hair: '#5b3d36' },
  { id: 'mint', label: 'Mint', shirt: '#65aa88', hair: '#3c5143' },
  { id: 'violet', label: 'Violet', shirt: '#9278c7', hair: '#413756' },
  { id: 'gold', label: 'Gold', shirt: '#d8a641', hair: '#59462c' },
  { id: 'rose', label: 'Rose', shirt: '#d76d9b', hair: '#56364b' },
] as const;

export type AvatarId = (typeof AVATARS)[number]['id'];
export type AvatarFacing = 'up' | 'down' | 'left' | 'right';

const DEFAULT_AVATAR: AvatarId = 'sky';
const spriteFiles: Record<AvatarFacing, string> = {
  up: 'player/player_back.png',
  down: 'player/player_walk.png',
  left: 'player/player_side.png',
  right: 'player/player_side.png',
};
const imageCache = new Map<string, HTMLImageElement>();
const tintedCache = new Map<string, HTMLCanvasElement>();

export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && AVATARS.some((avatar) => avatar.id === value);
}

function sourceImage(file: string): HTMLImageElement {
  let image = imageCache.get(file);
  if (!image) {
    image = new Image();
    image.src = `${import.meta.env.BASE_URL}assets/${file}`;
    imageCache.set(file, image);
  }
  return image;
}

function colorDistance(r: number, g: number, b: number, color: readonly number[]): number {
  return Math.hypot(r - color[0], g - color[1], b - color[2]);
}

function rgb(hex: string): readonly [number, number, number] {
  return [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
}

function tintedSprite(avatarId: AvatarId, facing: AvatarFacing): HTMLCanvasElement | null {
  const file = spriteFiles[facing];
  const key = `${avatarId}:${file}`;
  const cached = tintedCache.get(key);
  if (cached) return cached;
  const image = sourceImage(file);
  if (!image.complete || image.naturalWidth === 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const avatar = AVATARS.find((item) => item.id === avatarId) ?? AVATARS[0];
  const baseShirt = rgb('#7599cb');
  const baseHair = rgb('#314455');
  const shirt = rgb(avatar.shirt);
  const hair = rgb(avatar.hair);
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const offset = (y * canvas.width + x) * 4;
      const alpha = pixels.data[offset + 3];
      if (alpha === 0) continue;
      const r = pixels.data[offset];
      const g = pixels.data[offset + 1];
      const b = pixels.data[offset + 2];
      const isHair = y < canvas.height * 0.4 && colorDistance(r, g, b, baseHair) < 34;
      const isShirt = colorDistance(r, g, b, baseShirt) < 48;
      if (!isHair && !isShirt) continue;
      const base = isHair ? baseHair : baseShirt;
      const target = isHair ? hair : shirt;
      const brightness = Math.min(1.25, (r + g + b) / (base[0] + base[1] + base[2]));
      pixels.data[offset] = Math.min(255, Math.round(target[0] * brightness));
      pixels.data[offset + 1] = Math.min(255, Math.round(target[1] * brightness));
      pixels.data[offset + 2] = Math.min(255, Math.round(target[2] * brightness));
    }
  }
  context.putImageData(pixels, 0, 0);
  tintedCache.set(key, canvas);
  return canvas;
}

/** Draws the same tintable player sprite in the profile, classroom, library and canteen. */
export function drawAvatar(
  context: CanvasRenderingContext2D,
  avatarId: AvatarId,
  facing: AvatarFacing,
  x: number,
  y: number,
  width: number,
  height: number,
  options: { moving?: boolean; time?: number; seated?: boolean } = {},
): void {
  const sprite = tintedSprite(avatarId, facing) ?? tintedSprite(DEFAULT_AVATAR, facing);
  if (!sprite) {
    const image = sourceImage(spriteFiles[facing]);
    if (!image.complete) image.addEventListener('load', () => {
      tintedCache.delete(`${avatarId}:${spriteFiles[facing]}`);
      drawAvatar(context, avatarId, facing, x, y, width, height, options);
    }, { once: true });
    return;
  }
  const bob = options.moving ? Math.sin((options.time ?? 0) * Math.PI * 18) * 2.5 : 0;
  const scale = options.seated ? 0.85 : 1;
  const fit = Math.min(width / sprite.width, height / sprite.height);
  const drawWidth = sprite.width * fit;
  const drawHeight = sprite.height * fit;
  context.save();
  context.translate(x + width / 2, y + height + bob + (options.seated ? 8 : 0));
  context.scale(scale, scale);
  if (facing === 'left') context.scale(-1, 1);
  context.imageSmoothingEnabled = false;
  context.drawImage(sprite, -drawWidth / 2, -drawHeight, drawWidth, drawHeight);
  context.restore();
}

export function renderAvatarPicker(container: HTMLElement, selected: AvatarId, onSelect: (avatarId: AvatarId) => void): void {
  container.replaceChildren();
  for (const avatar of AVATARS) {
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.className = `avatar-choice${avatar.id === selected ? ' is-selected' : ''}`;
    choice.setAttribute('aria-label', `${avatar.label} avatar`);
    choice.setAttribute('aria-pressed', String(avatar.id === selected));
    const canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 84;
    canvas.setAttribute('aria-hidden', 'true');
    choice.append(canvas);
    const name = document.createElement('span');
    name.textContent = avatar.label;
    choice.append(name);
    const image = sourceImage(spriteFiles.down);
    const paint = (): void => drawAvatar(canvas.getContext('2d')!, avatar.id, 'down', 0, 0, 72, 82);
    if (image.complete && image.naturalWidth > 0) paint();
    else image.addEventListener('load', paint, { once: true });
    choice.addEventListener('click', () => {
      container.querySelectorAll<HTMLButtonElement>('.avatar-choice').forEach((button) => {
        const active = button === choice;
        button.classList.toggle('is-selected', active);
        button.setAttribute('aria-pressed', String(active));
      });
      onSelect(avatar.id);
    });
    container.append(choice);
  }
}
