import { auth } from '../firebase';

const SCRIPT_URL = 'https://script.google.com/a/macros/msteinert.com/s/AKfycbxAW9xuK9qoyFnLGimWxg8ptM0Kx7oF6PIl_MKvdCn1TUtUbNNtF5c5UbweI6AwsBXo/exec';

/**
 * POST to Apps Script through a hidden iframe so its postMessage response is
 * readable. A no-cors fetch silently hides server-side errors and made this
 * integration impossible to diagnose from the app.
 */
function postToAppsScript(fields) {
  return new Promise((resolve, reject) => {
    const requestId = fields.requestId;
    const iframe = document.createElement('iframe');
    iframe.name = `service-email-${requestId}`;
    iframe.title = 'Service email notification';
    iframe.style.display = 'none';

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = SCRIPT_URL;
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
      finish(reject, new Error('Apps Script did not respond to the email notification within 25 seconds. Check the deployed web-app version and Apps Script execution log.'));
    }, 25000);

    window.addEventListener('message', handleMessage);
    document.body.append(iframe, form);
    form.submit();
  });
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

    const recipients = technicians
      .filter((technician) => technician.active !== false && technician.receiveRequestEmails === true)
      .map((technician) => String(technician.email || '').trim())
      .filter((email) => /^[^\s@]+@msteinert\.com$/i.test(email));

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
    });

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
