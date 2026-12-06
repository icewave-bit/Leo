import { atomWithStorage } from 'jotai/utils';

/** Версия, для которой «что нового» уже закрыли. null — ещё не закрывали. */
export const seenAppVersionAtom = atomWithStorage<string | null>('leo-whats-new-seen-v2', null);
