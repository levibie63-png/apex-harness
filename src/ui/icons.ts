import { Bug, Code2, Gamepad2, Globe, Image, Lightbulb, Music, PenLine, Rocket, Search, Sparkles } from 'lucide-react';

/** Icons a home tile can use. Kept apart from main.tsx so Settings can offer the same list. */
export const ICONS: Record<string, typeof Bug> = { gamepad: Gamepad2, search: Search, bug: Bug, pen: PenLine, code: Code2, globe: Globe, image: Image, music: Music, rocket: Rocket, idea: Lightbulb, sparkles: Sparkles };
export const ICON_NAMES = Object.keys(ICONS);
