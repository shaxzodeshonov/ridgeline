import assets from '../../ASSETS.md?raw';
import { el } from './dom.ts';

export interface Credit { what: string; author: string; link: string; license: string }

/** Reads the table in ASSETS.md, so this screen can never differ from it. */
export function readCredits(text: string): Credit[] {
  return text.split('\n').filter((line) => line.startsWith('| `')).map((line) => {
    const cells = line.split('|').map((c) => c.trim());
    return { what: cells[2]!, author: cells[3]!, link: cells[4]!, license: cells[5]! };
  });
}

export function creditsList(): HTMLElement {
  return el('div.credits', {},
    ...readCredits(assets).map((c) => el('p', {}, el('b', {}, c.what.replaceAll('`', '')), ` by ${c.author.replaceAll('`', '')}. `,
      ...(c.link.startsWith('https://') ? [el('a', { href: c.link, target: '_blank', rel: 'noopener' }, c.license)] : [c.license]))),
    el('p', {}, 'Made with ', el('b', {}, 'three.js'), ' (MIT) and ', el('b', {}, 'Rapier'), ' (Apache 2.0).'));
}
