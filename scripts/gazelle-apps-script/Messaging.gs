/**
 * Email notifications for piano service requests.
 *
 * Called by Code.gs only after the Firebase ID token is validated.
 * Uses MailApp, so no paid email provider is required.
 */

function notifyServiceRequestActivity_(notification) {
  notification = notification || {};
  const eventType = String(notification.eventType || '');
  const ticket = notification.ticket || {};
  if (!['created', 'cleared'].includes(eventType)) throw new Error('Unsupported notification event.');
  if (!ticket.id) throw new Error('A service request ID is required.');

  // Send each activity type at most once per ticket lifetime. Reopening and
  // clearing the same ticket again must not resend its activity notification.
  // Creation and clearing remain separate events, each deduplicated independently.
  const eventKey = emailPropertyKey_('request_activity_' + eventType + '-' + ticket.id);
  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty(eventKey)) return { sent: false, reason: 'already_sent' };

  const recipients = Array.isArray(notification.recipients)
    ? [...new Set(notification.recipients.map((email) => String(email || '').trim().toLowerCase())
      .filter((email) => /^[^\s@]+@msteinert\.com$/.test(email)))]
    : [];
  const details = formatRequestEmailDetails_(ticket);
  const isCleared = eventType === 'cleared';
  const subjectPrefix = isCleared ? 'Service request cleared' : 'New service request created';
  const subject = subjectPrefix + ': ' + details.shortTitle;
  let sentCount = 0;

  // Team activity notifications are controlled by each technician's opt-in.
  if (recipients.length) {
    const body = [
      isCleared ? 'A service request has been cleared.' : 'A new service request has been created.',
      '',
      details.fullText,
      ...(isCleared ? ['', 'Work logged:', formatWorkEntries_(ticket.timeEntries)] : []),
      '',
      'Piano Service Ticketing',
    ].join('\n');
    MailApp.sendEmail({
      to: recipients.join(','),
      subject: subject,
      body: body,
      name: 'Steinert Service Team',
    });
    sentCount += recipients.length;
  }

  // The submitter only receives a completion email if they explicitly asked for one.
  if (isCleared && ticket.requestConfirmationEmail === true) {
    const recipientEmail = String(ticket.submitterEmail || '').trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      sendServiceRequestCompletedEmail_({
        requestId: ticket.id,
        recipientEmail: recipientEmail,
        requestConfirmationEmail: true,
        piano: details.piano,
        serviceType: details.serviceType,
        completedAt: ticket.clearedAt || new Date(),
      });
      sentCount++;
    }
  }

  // Do not permanently suppress later notifications when nobody was eligible.
  // This also makes the skipped reason visible to the app instead of treating it as sent.
  if (sentCount === 0) {
    return {
      sent: false,
      recipientCount: 0,
      reason: isCleared && ticket.requestConfirmationEmail === true
        ? 'No eligible technician recipient and the submitter confirmation email could not be sent. Check the submitter email and technician opt-ins.'
        : 'No eligible email recipients. Enable request emails for at least one active technician, or enable the submitter confirmation email when creating the request.',
    };
  }

  // Mark this specific activity handled only after all applicable sends succeed.
  // MailApp errors are thrown back to Code.gs and are not marked as handled.
  properties.setProperty(eventKey, new Date().toISOString());
  return { sent: true, recipientCount: sentCount };
}

function sendServiceRequestCompletedEmail_(details) {
  details = details || {};
  if (details.requestConfirmationEmail !== true) {
    return { sent: false, reason: 'confirmation_not_requested' };
  }

  const requestId = String(details.requestId || '').trim();
  const recipientEmail = String(details.recipientEmail || '').trim();
  if (!requestId) throw new Error('A stable requestId is required to send a completion email.');
  if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
    return { sent: false, reason: 'missing_or_invalid_recipient' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const sentKey = emailPropertyKey_('completion_email_sent_' + requestId);
    if (properties.getProperty(sentKey)) return { sent: false, reason: 'already_sent' };

    const piano = String(details.piano || 'your piano');
    const serviceType = String(details.serviceType || 'Service request');
    const completedAt = formatCompletionDate_(details.completedAt);
    MailApp.sendEmail({
      to: recipientEmail,
      subject: 'Your piano service request is complete',
      body: [
        'Hello,',
        '',
        'Your piano service request has been marked completed.',
        '',
        'Piano: ' + piano,
        'Service: ' + serviceType,
        'Completed: ' + completedAt,
        '',
        'Thank you,',
        'Steinert Service Team',
      ].join('\n'),
      name: 'Steinert Service Team',
    });
    properties.setProperty(sentKey, new Date().toISOString());
    return { sent: true };
  } finally {
    lock.releaseLock();
  }
}

function formatRequestEmailDetails_(ticket) {
  const piano = ticket.piano || {};
  const pianoName = [
    [piano.make, piano.model].filter(Boolean).join(' '),
    piano.serialNumber ? 'S/N ' + piano.serialNumber : '',
    piano.location || '',
  ].filter(Boolean).join(' · ') || 'Piano details unavailable';
  const serviceType = ticket.otherServiceType && ticket.serviceType === 'Other'
    ? ticket.otherServiceType
    : String(ticket.serviceType || 'Service request');
  const shortTitle = [pianoName, serviceType].filter(Boolean).join(' — ');
  const lines = [
    'Request ID: ' + String(ticket.id || ''),
    'Piano: ' + pianoName,
    'Service type: ' + serviceType,
    'Status: ' + String(ticket.status || ''),
    'Due date: ' + String(ticket.dueDate || 'Not set'),
    'Priority: ' + String(ticket.priority || 'Not set'),
    'Submitted by: ' + String(ticket.submitterName || 'Not recorded'),
    'Submitter email: ' + String(ticket.submitterEmail || 'Not recorded'),
    'Created: ' + formatCompletionDate_(ticket.createdAt),
    'Notes / description: ' + String(ticket.notes || 'None'),
  ];
  return { piano: pianoName, serviceType: serviceType, shortTitle: shortTitle, fullText: lines.join('\n') };
}

function formatWorkEntries_(entries) {
  if (!Array.isArray(entries) || !entries.length) return 'No work log entry was attached to the clearing action.';
  return entries.map((entry, index) => [
    (index + 1) + '.',
    'Technician: ' + String(entry.technicianName || entry.technicianId || 'Not recorded'),
    'Date worked: ' + formatCompletionDate_(entry.workedAt || entry.loggedAt),
    'Hours: ' + String(entry.hours ?? 'Not recorded'),
    'Work notes: ' + String(entry.serviceNotes || 'None'),
  ].join('\n')).join('\n\n');
}

function emailPropertyKey_(value) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value),
    Utilities.Charset.UTF_8
  );
  const hex = digest.map((byte) => ('0' + ((byte + 256) % 256).toString(16)).slice(-2)).join('');
  return 'email_' + hex;
}

function formatCompletionDate_(value) {
  if (!value) return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMM d, yyyy');
  let date = value;
  if (date && typeof date.toDate === 'function') date = date.toDate();
  if (date && typeof date === 'object' && Number.isFinite(Number(date.seconds))) {
    date = new Date(Number(date.seconds) * 1000);
  }
  if (!(date instanceof Date)) date = new Date(date);
  if (isNaN(date.getTime())) return String(value);
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'MMM d, yyyy');
}

/** Manual test: replace the recipient and run only when you intend to send a real email. */
function testServiceRequestCompletionEmail() {
  const recipientEmail = 'replace-with-your-email@example.com';
  if (recipientEmail.indexOf('replace-with-your-email') === 0) {
    throw new Error('Edit recipientEmail in testServiceRequestCompletionEmail() before running.');
  }
  return sendServiceRequestCompletedEmail_({
    requestId: 'manual-email-test-' + Utilities.getUuid(),
    recipientEmail: recipientEmail,
    requestConfirmationEmail: true,
    piano: 'Steinway Model B — Serial 284731 (test)',
    serviceType: 'Tuning (test)',
    completedAt: new Date(),
  });
}
