import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { APPS_SCRIPT_URL } from '../constants/appsScript';


/**
 * POST to Apps Script through a hidden iframe so its postMessage response is
 * readable. A no-cors fetch silently hides server-side errors and made this
 * integration impossible to diagnose from the app.
 */
function postToAppsScript(fields, operationLabel = 'Apps Script request') {
  return new Promise((resolve, reject) => {
    const requestId = fields.requestId;
    const iframe = document.createElement('iframe');
    iframe.name = `service-email-${requestId}`;
    iframe.title = 'Service email notification';
    iframe.style.display = 'none';

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = APPS_SCRIPT_URL;
    form.target = iframe.name;
    form.style.display = 'none';

    Object.entries(fields).forEach(([name, value]) => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = String(value);
      form.appendChild(input);
    });

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      clearTimeout(timeout);
      form.remove();
      iframe.remove();
    };
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };
    const handleMessage = (event) => {
      const trustedAppsScriptOrigin = event.origin === 'https://script.google.com' || /^https:\/\/(?:[a-z0-9-]+\.)*googleusercontent\.com$/i.test(event.origin);
      if (!trustedAppsScriptOrigin || !event.data || event.data.requestId !== requestId) return;
      if (event.data.type === 'gazelle-bridge-error') {
        finish(reject, new Error(event.data.error || 'Apps Script rejected the email notification.'));
      } else if (event.data.type === 'gazelle-bridge-result') {
        finish(resolve, event.data.result || {});
      }
    };
    const timeout = setTimeout(() => {
      finish(reject, new Error(`Apps Script did not respond to the ${operationLabel.toLowerCase()} within 25 seconds. Check the deployed web-app version and Apps Script execution log. If you are using Safari on iOS, go to Settings > Apps > Safari and make sure "Prevent Cross-Site Tracking" is turned off.`));
    }, 25000);

    window.addEventListener('message', handleMessage);
    document.body.append(iframe, form);
    form.submit();
  });
}

/**
 * Resolve notification eligibility in one place so callers can avoid invoking
 * Apps Script when no email is actually requested.
 */
export function getServiceRequestEmailRecipients(eventType, ticket, technicians = []) {
  const recipients = technicians
    .filter((technician) => technician.active !== false && technician.receiveRequestEmails === true)
    .map((technician) => String(technician.email || '').trim())
    .filter((email) => /^[^\s@]+@msteinert\.com$/i.test(email));

  const submitterEmail = String(ticket?.submitterEmail || '').trim();
  const submitterEligible = eventType === 'cleared' &&
    ticket?.requestConfirmationEmail === true &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail);

  return { recipients, submitterEligible, hasRecipients: recipients.length > 0 || submitterEligible };
}

/**
 * Best-effort email notification through the existing Apps Script web app.
 * Email failures must not roll back or make a saved service request appear to fail.
 */
export async function notifyServiceRequestActivity(eventType, ticket, technicians = []) {
  try {
    const user = auth.currentUser;
    if (!user || !ticket?.id) {
      const reason = 'No signed-in user or request ID was available.';
      console.warn('Service request email notification skipped:', reason);
      return { sent: false, recipientCount: 0, reason };
    }

    // Avoid calling Apps Script at all when this event has no eligible recipients.
    const { recipients, submitterEligible, hasRecipients } =
      getServiceRequestEmailRecipients(eventType, ticket, technicians);
    if (!hasRecipients) {
      const reason = 'No eligible email recipients; notification skipped.';
      console.info('Service request email notification skipped:', {
        eventType,
        ticketId: ticket.id,
        technicianRecipientCount: 0,
        submitterRequestedConfirmation: ticket.requestConfirmationEmail === true,
      });
      return { sent: false, skipped: true, recipientCount: 0, reason };
    }

    const idToken = await user.getIdToken();
    const requestId = `${eventType}-${ticket.id}-${Date.now()}`;
    const notification = {
      notificationId: requestId,
      eventType,
      ticket: {
        id: ticket.id,
        piano: ticket.piano || null,
        serviceType: ticket.serviceType || '',
        otherServiceType: ticket.otherServiceType || '',
        dueDate: ticket.dueDate || '',
        priority: ticket.priority ?? '',
        notes: ticket.notes || '',
        status: ticket.status || '',
        createdAt: ticket.createdAt || null,
        clearedAt: ticket.clearedAt || null,
        submitterName: ticket.submitterName || '',
        submitterEmail: ticket.submitterEmail || '',
        requestConfirmationEmail: ticket.requestConfirmationEmail === true,
        timeEntries: ticket.timeEntries || [],
      },
      recipients,
    };

    const result = await postToAppsScript({
      action: 'notifyServiceRequest',
      requestId,
      idToken,
      notification: JSON.stringify(notification),
    }, 'Email notification');

    if (!result.sent) {
      console.warn('Apps Script processed the service request notification but sent no email.', {
        eventType,
        ticketId: ticket.id,
        reason: result.reason || 'No opted-in technician recipient or confirmation email recipient.',
        technicianRecipientCount: recipients.length,
        submitterRequestedConfirmation: ticket.requestConfirmationEmail === true,
      });
    } else {
      console.info('Service request email notification sent.', {
        eventType,
        ticketId: ticket.id,
        recipientCount: result.recipientCount,
      });
    }
    return result;
  } catch (error) {
    // Keep the saved request successful, but return the failure so the UI can report it.
    console.warn('Service request email notification could not be sent.', error);
    return { sent: false, recipientCount: 0, reason: error?.message || 'Apps Script notification failed.' };
  }
}


function asDate(value) {
  if (value && typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  if (value && typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  const parsed = value ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
}

function dateOnly(value) {
  const date = asDate(value);
  if (!date) return '';
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function displayWorkDate(value) {
  const date = asDate(value);
  return date ? date.toLocaleDateString() : '';
}

/**
 * Writes one Gazelle client-log entry for a cleared Gazelle piano ticket.
 * Last-service date is changed only when the ticket is marked as tuning.
 */
export async function syncGazelleServiceHistory(ticket, piano, workLog = [], isTuning = false) {
  let pianoRecord = piano || ticket?.piano || null;
  const ticketPianoId = String(ticket?.pianoId || '').trim();

  // Gazelle piano IDs are stored raw when a request is created from the
  // Gazelle piano list, while older/imported tickets may use the gazelle__
  // prefix. Do not rely on that prefix to recognize a Gazelle piano: request
  // list pages often have no embedded piano object at all.
  if (!pianoRecord?.gazelleId || pianoRecord?.source !== 'gazelle') {
    const candidateIds = [...new Set([
      ticketPianoId.startsWith('gazelle__') ? ticketPianoId.slice('gazelle__'.length) : ticketPianoId,
      pianoRecord?.gazelleId,
      pianoRecord?.id,
    ].map((value) => String(value || '').trim()).filter(Boolean))];

    for (const gazelleId of candidateIds) {
      try {
        const cached = await getDoc(doc(db, 'gazellePianosCache', gazelleId));
        if (!cached.exists()) continue;
        const data = cached.data();
        const client = data.client || data.ownerClient || data.privateClient || data.customer || {};
        pianoRecord = {
          ...data,
          id: ticketPianoId || gazelleId,
          source: 'gazelle',
          gazelleId: String(data.id || gazelleId),
          gazelleClientId: data.gazelleClientId || data.clientId || client.id || client.referenceId || data.customerId || '',
        };
        break;
      } catch (lookupError) {
        console.warn('Unable to load cached Gazelle piano before syncing service history.', {
          gazelleId,
          error: lookupError,
        });
      }
    }
  }

  const gazellePianoId = String(pianoRecord?.gazelleId || '').trim();
  if (!gazellePianoId || pianoRecord?.source !== 'gazelle') {
    return { skipped: true, reason: 'The ticket piano could not be matched to a Gazelle piano in the cache.' };
  }

  const clientId = String(pianoRecord?.gazelleClientId || pianoRecord?.clientId || '').trim();
  if (!clientId) {
    throw new Error('The Gazelle piano is missing its client ID. Check the client association in Gazelle and reopen the piano.');
  }

  const entries = Array.isArray(workLog) ? workLog : [];
  const datedEntries = entries
    .map((entry) => ({ entry, date: asDate(entry.workedAt) }))
    .filter((item) => item.date)
    .sort((a, b) => b.date.getTime() - a.date.getTime());
  const serviceDate = dateOnly(datedEntries[0]?.date || new Date());
  const requestType = String(
    ticket?.otherServiceType && ticket?.serviceType === 'Other'
      ? ticket.otherServiceType
      : ticket?.serviceType || 'Service request'
  ).trim();
  const technicians = [...new Set(entries
    .map((entry) => String(entry.technicianName || entry.technicianId || '').trim())
    .filter(Boolean))];
  const totalHours = entries.reduce((total, entry) => {
    const hours = Number(entry.hours);
    return total + (Number.isFinite(hours) && hours > 0 ? hours : 0);
  }, 0);
  const resolutions = entries
    .map((entry) => String(entry.serviceNotes || '').trim())
    .filter(Boolean);
  const notes = [
    'Technician: ' + (technicians.join(', ') || 'Not specified'),
    'Request Type: ' + (requestType || 'Service request'),
    'Request: ' + (String(ticket?.notes || '').trim() || 'No request notes'),
    'Hours: ' + totalHours,
    'Resolution: ' + (resolutions.join('\n') || 'Not specified'),
  ].join('\n').slice(0, 9500);

  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to the ticketing app before syncing Gazelle service history.');

  const idToken = await user.getIdToken();
  const requestId = 'gazelle-history-' + ticket.id + '-' + Date.now();
  const result = await postToAppsScript({
    action: 'logServiceHistory',
    requestId,
    idToken,
    serviceHistory: JSON.stringify({
      // Stable across retries: the server uses this key to avoid duplicate
      // Gazelle client-log entries when a response is lost after a successful write.
      operationId: 'ticket-' + String(ticket.id) + '-work-' +
        entries.map((entry) => String(entry.id)).sort().join('-'),
      clientId,
      pianoId: gazellePianoId,
      notes,
      isTuning: isTuning === true,
      serviceDate,
    }),
  }, 'Gazelle service-history update');

  if (!result?.success || !result?.historyLogged) {
    throw new Error('Gazelle did not confirm that the service-history entry was saved.');
  }
  return result;
}
