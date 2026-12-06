import { atomWithStorage } from 'jotai/utils';

/** Репетитор закрыл просьбу перепроверить пояса после перехода на каталог. */
export const timezoneCatalogAckAtom = atomWithStorage<boolean>('leo-tz-catalog-ack', false);
