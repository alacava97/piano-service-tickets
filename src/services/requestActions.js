import { markTicketTimeEntriesGazelleSynced } from './tickets';
import { syncGazelleServiceHistory } from './messaging';
import { isTuningService } from '../constants/serviceTypes';

function withTechnicianNames(entries, technicians) {
  return entries.map((entry) => ({
    ...entry,
    technicianName: technicians.find((technician) => technician.id === entry.technicianId)?.name ||
      entry.technicianName ||
      entry.technicianId ||
      '',
  }));
}

/**
 * Sync unsynced work logs using the same policy from both request pages.
 * The Firestore work log is already persisted before this function is called;
 * integration failures are returned as status values and never undo that write.
 */
export async function syncTicketWorkLogs({
  ticket,
  piano = ticket?.piano || null,
  entries = [],
  technicians = [],
  serviceTypeSettings = [],
}) {
  const pendingEntries = entries.filter((entry) => entry?.id && !entry.gazelleHistorySyncedAt);
  const shouldRetryTuningDate = ticket?.status === 'cleared' &&
    isTuningService(ticket, serviceTypeSettings) &&
    entries.some((entry) => entry?.id);
  // A work log may have been synced when hours were entered, before the
  // request was completed. Revisit that same idempotent operation on clear so
  // the Apps Script can retry a missed last-tuned update without duplicating
  // the Gazelle service-history entry.
  const entriesToSync = pendingEntries.length
    ? pendingEntries
    : shouldRetryTuningDate
      ? entries.filter((entry) => entry?.id).map(({ gazelleHistorySyncedAt, ...entry }) => entry)
      : [];
  if (!entriesToSync.length) return { status: 'already-synced', entries: [] };

  const isPotentialGazellePiano = piano?.source === 'gazelle' ||
    String(ticket?.pianoId || '').startsWith('gazelle__') ||
    !piano;

  try {
    const isTuning = isTuningService(ticket, serviceTypeSettings);
    const result = await syncGazelleServiceHistory(
      ticket,
      piano,
      withTechnicianNames(entriesToSync, technicians),
      isTuning
    );

    if (result?.skipped) {
      return {
        status: 'skipped',
        reason: result.reason || 'Gazelle service history was skipped.',
        relevant: isPotentialGazellePiano,
        entries: entriesToSync,
      };
    }

    // A successful history-log write is not enough for a tuning request:
    // do not report full success unless Gazelle confirms the last-tuned update.
    // The Apps Script operation ID makes retrying safe without duplicating history.
    if (isTuning && result?.lastTunedUpdated !== true) {
      throw new Error(result?.warning ||
        'Gazelle did not confirm that the piano last-tuned date was updated.');
    }

    await markTicketTimeEntriesGazelleSynced(ticket.id, entriesToSync);
    return {
      status: 'synced',
      entries: entriesToSync,
      syncedAt: new Date(),
      result,
    };
  } catch (error) {
    return {
      status: 'failed',
      reason: error?.message || 'Unknown Gazelle service-history error.',
      relevant: isPotentialGazellePiano,
      entries: entriesToSync,
    };
  }
}
