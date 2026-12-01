import type { RoomConfig, Rect, SeatZone } from '../../types';
import { openTopicBySlug } from '../../ui/bookshelf';
import { startQuiz } from '../ui';
import { LIBRARY_DATA } from '../../data/libraryData';
import { SHELF_ORDER, SHORT_TITLES } from '../../data/topicMeta';

export const DRAW_EXTRA_SHELF = true;
const SHELF_WIDTH = 80;
const SHELF_Y = 28;
const SHELF_HEIGHT = 116;
const SHELF_XS = [64, 217, 370, 523, 676, 829];

const shelves: Array<Rect & { id: string; slug: string; title: string }> = SHELF_ORDER.map((slug, index) => {
  const topic = LIBRARY_DATA.topics.find((candidate) => candidate.slug === slug);
  if (!topic) throw new Error(`Missing library topic data for ${slug}`);
  return {
    id: `shelf-${slug}`,
    slug,
    title: SHORT_TITLES[slug] ?? topic.title,
    x: SHELF_XS[index],
    y: SHELF_Y,
    w: SHELF_WIDTH,
    h: SHELF_HEIGHT,
  };
});

const tables: Rect[] = [
  { x: 188, y: 260, w: 112, h: 64 },
  { x: 424, y: 260, w: 112, h: 64 },
  { x: 660, y: 260, w: 112, h: 64 },
];

const seatRects: SeatZone[] = [
  { id: 'seat-1', x: 204, y: 296, w: 80, h: 44, seatX: 214, seatY: 248, facing: 'up' },
  { id: 'seat-3', x: 440, y: 296, w: 80, h: 44, seatX: 450, seatY: 248, facing: 'up' },
  { id: 'seat-5', x: 676, y: 296, w: 80, h: 44, seatX: 686, seatY: 248, facing: 'up' },
];

export const libraryRoom: RoomConfig = {
  background: 'classroom.svg',
  bounds: { x: 24, y: 14, w: 912, h: 511 },
  spawn: { x: 126, y: 425 },
  obstacles: [...shelves, ...tables],
  zones: [
    ...shelves.map(({ id, slug, title, ...rect }) => ({ ...rect, h: rect.h + 30, id, label: title, debugLabel: slug, onInteract: () => openTopicBySlug(slug) })),
    { id: 'door-classroom', label: 'Classroom', x: 48, y: 444, w: 72, h: 80, onInteract: () => window.dispatchEvent(new Event('go-home')) },
    { id: 'door-quiz', label: 'Quiz', x: 444, y: 444, w: 72, h: 80, onInteract: startQuiz },
    { id: 'door-canteen', label: 'Canteen', x: 840, y: 444, w: 72, h: 80, onInteract: () => window.dispatchEvent(new Event('go-canteen')) },
  ],
  seats: seatRects,
  art: [
    ...shelves.filter((shelf) => shelf.slug !== 'searching-sorting' || DRAW_EXTRA_SHELF).map(({ x, y, w, h }) => ({ file: 'bookshelf.svg', rect: { x, y, w, h } })),
    ...tables.map((rect) => ({ file: 'desk-upper-left.svg', rect })),
  ],
};
