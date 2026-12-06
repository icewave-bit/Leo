import { useEffect, useState } from 'react';
import { useAtom } from 'jotai';
import { seenAppVersionAtom } from '../atoms/seenAppVersion';
import { timezoneCatalogAckAtom } from '../atoms/timezoneCatalogAck';
import { APP_VERSION, formatDeployDate } from '../constants/appVersion';
import { CHANGELOG } from '../data/changelog';
import { ChangelogDialog } from './settings/ChangelogDialog';
import { DrawerSpoiler } from './DrawerSpoiler';

export function WhatsNewNotice() {
  const [seen, setSeen] = useAtom(seenAppVersionAtom);
  const [tzAcked] = useAtom(timezoneCatalogAckAtom);
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const release = CHANGELOG.find((note) => note.version === APP_VERSION);

  useEffect(() => {
    setReady(true);
  }, []);

  if (!ready || !tzAcked || hidden || seen === APP_VERSION || !release) return null;

  return (
    <div className="whats-new-layer">
      <button
        type="button"
        className="whats-new-layer__scrim"
        aria-label="Скрыть до следующего запуска"
        onClick={() => setHidden(true)}
      />
      <div className="whats-new" role="dialog" aria-modal="true" aria-labelledby="whats-new-title">
        <div className="whats-new__head">
          <div className="whats-new__heading">
            <h2 id="whats-new-title" className="whats-new__title">
              Что нового в {APP_VERSION}
            </h2>
            <time className="whats-new__date" dateTime={release.date}>
              {formatDeployDate(release.date)}
            </time>
          </div>
          <div className="whats-new__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setArchiveOpen(true)}>
              Архив
            </button>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => setSeen(APP_VERSION)}>
              Понятно
            </button>
          </div>
        </div>
        <div className="whats-new__body">
          {release.sections.map((section) => (
            <DrawerSpoiler key={section.title} title={section.title} className="whats-new__spoiler" scrollOnOpen>
              <ul className="whats-new__list">
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </DrawerSpoiler>
          ))}
        </div>
      </div>
      <ChangelogDialog open={archiveOpen} onClose={() => setArchiveOpen(false)} />
    </div>
  );
}
