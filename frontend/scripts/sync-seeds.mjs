// Prebuild step: copy the lesson seed into public/data so the built site serves
// /static/dist/data/lessons_seed.json alongside the bundled copy.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(frontendRoot, '..', 'backend', 'seeds', 'lessons_seed.json');
const target = join(frontendRoot, 'public', 'data', 'lessons_seed.json');

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log(`Synced ${source} -> ${target}`);
