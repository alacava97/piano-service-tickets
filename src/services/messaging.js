import { auth } from '../firebase';

const SCRIPT_URL = 'https://script.google.com/a/macros/msteinert.com/s/AKfycbxAW9xuK9qoyFnLGimWxg8ptM0Kx7oF6PIl_MKvdCn1TUtUbNNtF5c5UbweI6AwsBXo/exec';

/**
 * Best-effort email notification through the existing Apps Script web app.
 * Email failures must not roll back or make a saved service request appear to fail.
 */
export async function notifyServiceRequestActivity(eventType, ticket, technicians = []) {
  try {
    const user = auth.currentUser;
    if (!user || !ticket?.id) return;

    const recipients = technicians
    .filter((technician) => technician.active !== false && technician.receiveRequestEmails === true)
    .map((technician) => String(technician.email || '').trim())
    .filter((email) => /^[^\s@]+@msteinert\.com$/i.test(email));

    const idToken = await user.getIdToken();
    const payload = {
    action: 'notifyServiceRequest',
    requestId: `${eventType}-${ticket.id}-${Date.now()}`,
    idToken,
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

  // Apps Script's web app accepts form POSTs; no-cors avoids a cross-origin
  // preflight. The server validates the Firebase ID token before sending mail.
    const form = new URLSearchParams({
    action: payload.action,
    requestId: payload.requestId,
    idToken: payload.idToken,
    notification: JSON.stringify({
      eventType: payload.eventType,
      ticket: payload.ticket,
      recipients: payload.recipients,
    }),
  });

    await fetch(SCRIPT_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: form.toString(),
    });
  } catch (error) {
    console.warn('Service request email notification could not be sent.', error);
  }
}
