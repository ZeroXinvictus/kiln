import { c, gradient, palette } from './theme.js';
import { homeRel, oneLine } from '../util.js';

export interface BannerInfo {
  version: string;
  provider: string;
  model: string;
  cwd: string;
  mode: string;
  session: string;
  resumed: boolean;
  mcp: string;
}

export function banner(info: BannerInfo): string[] {
  const mark = gradient('KILN', palette.ember, palette.glow);
  const top = ` ${c.bold(mark)} ${c.faint(`v${info.version}`)}`;
  const sub = ` ${c.faint('terminal coding agent')}`;
  const lines: string[] = [
    '',
    top,
    sub,
    '',
    ` ${c.bone(info.model)} ${c.faint('on')} ${c.bone(info.provider)}`,
    ` ${c.faint(homeRel(info.cwd))}`,
    '',
  ];
  const meta: string[] = [`mode ${c.bone(info.mode)}`, info.resumed ? c.ash(`resumed ${oneLine(info.session, 24)}`) : c.ash(`session ${oneLine(info.session, 24)}`)];
  if (info.mcp) meta.push(c.ash(info.mcp));
  lines.push(` ${meta.join(c.faint(' · '))}`);
  lines.push(' ');
  lines.push(` ${c.faint('type a task · / for commands · shift+tab cycles mode · esc interrupts')}`);
  return lines;
}
