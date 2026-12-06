import { useEffect, useState } from 'react';
import { useAtom } from 'jotai';
import { timezoneCatalogAckAtom } from '../atoms/timezoneCatalogAck';
import { ConfirmDialog } from './ConfirmDialog';

export function TimezoneCatalogNotice() {
  const [acked, setAcked] = useAtom(timezoneCatalogAckAtom);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
  }, []);

  if (!ready || acked) return null;

  const dismiss = () => setAcked(true);

  return (
    <ConfirmDialog
      open
      title="Проверьте часовые пояса"
      description="Пояса теперь выбираются из списка. Сверьте свой и у учеников."
      confirmLabel="Понятно"
      cancelLabel={null}
      onConfirm={dismiss}
      onCancel={dismiss}
    />
  );
}
