import { useEffect, useState } from 'react';
import { onSnapshot, orderBy, limit, query } from 'firebase/firestore';
import { logCol, type CallLog } from '../lib/groupCall';

/** Riwayat panggilan sebuah grup (30 terakhir, urut dari yang terlama). */
export function useCallLog(groupId: string | undefined, enabled = true): CallLog[] {
  const [logs, setLogs] = useState<CallLog[]>([]);
  useEffect(() => {
    if (!groupId || !enabled) { setLogs([]); return; }
    const unsub = onSnapshot(
      query(logCol(groupId), orderBy('startedAt', 'desc'), limit(30)),
      snap => setLogs(snap.docs.map(d => ({ ...(d.data() as CallLog), id: d.id })).reverse()),
      () => setLogs([])
    );
    return unsub;
  }, [groupId, enabled]);
  return logs;
}
