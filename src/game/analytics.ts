export type GameEvent = 'start' | 'crash' | 'finish' | 'restart';

/**
 * Play statistics: when a ride starts, where riders crash, finish times and restarts.
 * Nothing leaves the computer: no service is connected. Give `sendTo` a function to connect one.
 */
let sender: ((event: GameEvent, detail: Readonly<Record<string, number>>) => void) | null = null;

export function sendTo(next: typeof sender): void {
  sender = next;
}

export function track(event: GameEvent, detail: Readonly<Record<string, number>> = {}): void {
  sender?.(event, detail);
}
