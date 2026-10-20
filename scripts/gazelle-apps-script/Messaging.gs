/**
 * Email notifications for piano service requests.
 *
 * This file shares the Apps Script project's global scope with Code.gs.
 * It intentionally does not add a public web-app action: call the helper
 * from trusted server-side code after a request is confirmed completed.
 *
 * Uses Google's built-in MailApp service; no third-party email provider
 * is required. The first send will require the project owner to authorize
 * the mail-sending permission.
 */

/**
 * Sends a completion email once per request ID.
 *
 * Required details:
 *   requestId       Stable service-request ID
 *   recipientEmail  Email address recorded for the submitter
 *
 * Optional details:
 *   piano           Piano make/model/serial or display name
 *   serviceType     Service type, e.g. Tuning
 *   completedAt     Date/string to show in the email
 *
 * Returns {sent: true} when sent, or {sent: false, reason: ...} when skipped.
 * Throws if MailApp fails, so callers can log/retry the failure.
 */
function sendServiceRequestCompletedEmail_(details) {
  details = details || {};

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
    const sentKey = completionEmailSentPropertyKey_(requestId);
    if (properties.getProperty(sentKey)) {
      return { sent: false, reason: 'already_sent' };
    }

    const piano = String(details.piano || 'your piano');
    const serviceType = String(details.serviceType || 'Service request');
    const completedAt = formatCompletionDate_(details.completedAt);
    const subject = 'Your piano service request is complete';
    const body = [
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
    ].join('\n');

    MailApp.sendEmail({
      to: recipientEmail,
      subject: subject,
      body: body,
      name: 'Steinert Service Team',
    });

    // Mark sent only after MailApp succeeds. The stable request ID prevents
    // repeated completion updates from generating duplicate messages.
    properties.setProperty(sentKey, new Date().toISOString());
    return { sent: true };
  } finally {
    lock.releaseLock();
  }
}

/** Produces a valid, compact Script Properties key from the request ID. */
function completionEmailSentPropertyKey_(requestId) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    requestId,
    Utilities.Charset.UTF_8
  );
  const hex = digest.map(function (byte) {
    return ('0' + ((byte + 256) % 256).toString(16)).slice(-2);
  }).join('');
  return 'completion_email_sent_' + hex;
}

/** Formats dates consistently without failing on missing or legacy values. */
function formatCompletionDate_(value) {
  if (!value) return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'MMM d, yyyy');
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return String(value);
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'MMM d, yyyy');
}

/**
 * Optional manual test. Set the recipient to your own address before running.
 * This sends a real email and is deliberately not run automatically.
 */
function testServiceRequestCompletionEmail() {
  const recipientEmail = 'replace-with-your-email@example.com';
  if (recipientEmail.indexOf('replace-with-your-email') === 0) {
    throw new Error('Edit recipientEmail in testServiceRequestCompletionEmail() before running.');
  }

  return sendServiceRequestCompletedEmail_({
    requestId: 'manual-email-test-' + Utilities.getUuid(),
    recipientEmail: recipientEmail,
    piano: 'Steinway Model B — Serial 284731 (test)',
    serviceType: 'Tuning (test)',
    completedAt: new Date(),
  });
}
