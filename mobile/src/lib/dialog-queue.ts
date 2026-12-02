/**
 * Pure state for the in-app alert used on Android (iOS keeps the system
 * `Alert`). Same call shape as `Alert.alert`, so screens do not branch.
 */
export type DialogButtonStyle = 'default' | 'cancel' | 'destructive';

export interface DialogButton {
  text?: string;
  style?: DialogButtonStyle;
  onPress?: () => void;
}

export interface DialogRequest {
  id: number;
  title: string;
  message?: string;
  /** Empty means a single "OK" button. */
  buttons: DialogButton[];
}

export interface DialogLayout {
  /** Two buttons sit side by side; one or three+ stack, like iOS. */
  direction: 'row' | 'column';
  buttons: DialogButton[];
}

/**
 * iOS button order: with two buttons Cancel is on the left, when stacked it is
 * at the bottom. A missing button list becomes one "OK".
 */
export function arrangeButtons(buttons: DialogButton[], okLabel: string): DialogLayout {
  const list = buttons.length ? buttons : [{ text: okLabel, style: 'default' as const }];
  const cancel = list.filter((b) => b.style === 'cancel');
  const rest = list.filter((b) => b.style !== 'cancel');
  if (list.length === 2) return { direction: 'row', buttons: [...cancel, ...rest] };
  return { direction: 'column', buttons: [...rest, ...cancel] };
}

/**
 * What the hardware back button does: press the cancel button, or the only
 * button. With several real choices and no cancel it does nothing, so a
 * decision cannot be skipped by accident.
 */
export function backButton(buttons: DialogButton[]): DialogButton | null {
  const cancel = buttons.find((b) => b.style === 'cancel');
  if (cancel) return cancel;
  if (buttons.length <= 1) return buttons[0] ?? {};
  return null;
}

type Listener = () => void;

/** FIFO queue: a second alert waits until the first is answered. */
export function createDialogQueue() {
  let queue: DialogRequest[] = [];
  let nextId = 1;
  const listeners = new Set<Listener>();
  const emit = () => listeners.forEach((l) => l());

  return {
    push(title: string, message?: string, buttons?: DialogButton[]): number {
      const id = nextId++;
      queue = [...queue, { id, title, message, buttons: buttons ?? [] }];
      emit();
      return id;
    },
    /** Removes the shown alert; the next one (if any) becomes current. */
    dismiss(id: number) {
      const before = queue.length;
      queue = queue.filter((d) => d.id !== id);
      if (queue.length !== before) emit();
    },
    current(): DialogRequest | null {
      return queue[0] ?? null;
    },
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
