type Child = Node | string;

/** Makes an element: el('button.big', { onclick }, 'Ride'). */
export function el<K extends keyof HTMLElementTagNameMap>(what: K | `${K}.${string}`, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = what.split('.') as [K, ...string[]];
  const node = Object.assign(document.createElement(tag), props);
  if (classes.length > 0) node.className = classes.join(' ');
  node.append(...children);
  return node;
}
