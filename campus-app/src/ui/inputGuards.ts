/**
 * Shared UI focus / modal / popover guard for global 3D roam and shortcut handlers.
 * Protects against keyboard bleed-through into WASD/Space/shortcuts when typing
 * or interacting with <dialog open> or native/fallback [popover] menus.
 */
export function isEditableTarget(el: EventTarget | null | undefined): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return false;
}

export function isPopoverOpen(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    if (document.querySelector('[popover]:popover-open')) return true;
  } catch {
    // Fallback for browsers whose CSS selector engine does not support :popover-open
  }
  return Boolean(document.querySelector('[popover].open'));
}

export function isUiModalOrInputActive(target?: EventTarget | null): boolean {
  if (typeof document === 'undefined') return false;
  if (isEditableTarget(target) || isEditableTarget(document.activeElement)) return true;
  if (document.querySelector('dialog[open]')) return true;
  if (isPopoverOpen()) return true;
  return false;
}
