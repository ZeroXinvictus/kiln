import { paths, type Config } from './config.js';
import type { Preset } from './providers/index.js';
import { c } from './ui/theme.js';
import { homeRel } from './util.js';

function mask(key: string | undefined): string {
  if (!key) return c.faint('not set');
  return key.length <= 8 ? '********' : `${key.slice(0, 4)}...${key.slice(-3)}`;
}

export function configPreview(cfg: Config, activeId: string, model: string, presets: Preset[]): string[] {
  const row = (k: string, v: string) => `   ${c.bone(k.padEnd(14))}${v}`;
  const out = ['', row('file', c.ash(homeRel(paths.config()))), row('provider', c.ash(activeId)), row('model', c.ash(model)), row('mode', c.ash(cfg.mode)), row('max turns', c.ash(String(cfg.maxTurns)))];
  for (const p of presets) {
    const entry = cfg.providers[p.id];
    if (entry) out.push(row(`  ${p.id}`, c.ash(`key ${mask(entry.apiKey)}${entry.model ? `  model ${entry.model}` : ''}${entry.baseUrl ? `  url ${entry.baseUrl}` : ''}`)));
  }
  out.push(row('allow rules', c.ash(cfg.permissions.allow.length ? cfg.permissions.allow.join(', ') : 'none')));
  out.push(row('deny rules', c.ash(cfg.permissions.deny.length ? cfg.permissions.deny.join(', ') : 'none')));
  const servers = Object.keys(cfg.mcp);
  out.push(row('mcp', c.ash(servers.length ? servers.join(', ') : 'none')));
  return out;
}
