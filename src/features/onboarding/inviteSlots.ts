import { useSyncExternalStore } from 'react';

// The five "invite your first 5" slots, shared by the onboarding ring and the contacts picker
// so a text sent from Contacts fills the same circle. Lives for the onboarding session only.
export const INVITE_SLOTS = 5;

export type InviteSlot = {
  id: string;
  name: string;
  /** Local contact photo URI. */
  image?: string;
  /** Jello user (invited by username): their avatar path. */
  avatarPath?: string | null;
  userId?: string;
};

let slots: InviteSlot[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function addInviteSlot(slot: InviteSlot) {
  if (slots.length >= INVITE_SLOTS || slots.some((s) => s.id === slot.id)) return false;
  slots = [...slots, slot];
  emit();
  return true;
}

export function removeInviteSlot(id: string) {
  slots = slots.filter((s) => s.id !== id);
  emit();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => slots;

export function useInviteSlots() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
