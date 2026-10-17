import '../styles/HelpPage.css';

const sections = [
  {
    title: 'Sign in and navigate',
    content: (
      <>
        <p>Open Piano Service Tickets and choose <strong>Continue with Google</strong>. Sign in with your verified company Google account ending in <code>@msteinert.com</code>. If sign-in fails, check that you selected the right account and that your browser allows the sign-in pop-up.</p>
        <ul>
          <li><strong>Service Requests:</strong> review, filter, update, complete, and log work against requests.</li>
          <li><strong>Pianos:</strong> search and manage piano records, then open a piano’s service history.</li>
          <li><strong>Technicians:</strong> maintain the technician list used for time entries.</li>
          <li><strong>Settings:</strong> manage locations and the default due-date interval.</li>
        </ul>
        <p>On a phone, tap the menu icon to open navigation.</p>
      </>
    ),
  },
  {
    title: 'Find and review service requests',
    content: (
      <>
        <p>The Service Requests page opens in <strong>Sort by Due Date</strong> view. Active requests appear first; completed and closed requests are shown separately below.</p>
        <ul>
          <li>Requests are sorted by due date, then piano serial number.</li>
          <li>Use <strong>Group by Piano</strong> to organize requests under each piano.</li>
          <li>Use the filters to narrow results by service category, location, make, or model. Select the all-items option to clear a filter.</li>
          <li>In due-date view, select a request summary bar to expand its details. On mobile, tap the compact summary.</li>
        </ul>
        <p>If a request has no explicit due date, the app can calculate an effective date from its submission date and the default interval in Settings.</p>
      </>
    ),
  },
  {
    title: 'Submit a service request',
    content: (
      <>
        <ol>
          <li>Open <strong>Pianos</strong> and select the relevant piano.</li>
          <li>On the piano detail page, select <strong>New request</strong>.</li>
          <li>Choose a service type and, if needed, set a due date.</li>
          <li>Choose a priority from <strong>1 (highest)</strong> to <strong>5 (lowest)</strong>.</li>
          <li>Add notes describing the work or issue.</li>
          <li>Leave <strong>Request confirmation email</strong> selected if a confirmation email is wanted.</li>
          <li>Select <strong>Submit Service Request</strong>.</li>
        </ol>
        <p>If an active request already exists for the same piano and service, the app may offer <strong>Add to Existing Request</strong>. Use it to add a note and/or due-date information rather than creating a duplicate. At least a note or a due date must be provided.</p>
        <h3>Service types that create multiple requests</h3>
        <ul>
          <li><strong>Newly Unboxed:</strong> Initial Tuning and Initial Prep.</li>
          <li><strong>Newly Received:</strong> Initial Tuning, Initial Prep, and Initial Case Prep.</li>
          <li><strong>Sold Piano:</strong> Sold Tuning, Sold Prep, and Sold Case Prep.</li>
        </ul>
        <p>If matching active generated requests already exist, the app adds information to those requests instead of creating a second set. For <strong>Other</strong>, enter a description in the additional service-type field.</p>
      </>
    ),
  },
  {
    title: 'Update, complete, reopen, or delete a request',
    content: (
      <>
        <p>Expand a request to see its details and available actions.</p>
        <ul>
          <li><strong>Edit Request:</strong> change request details such as service type, due date, priority, notes, or confirmation-email preference.</li>
          <li><strong>Log Hours:</strong> record work performed.</li>
          <li><strong>Clear Request:</strong> mark work completed. If time has already been logged, the app can use the existing time log; otherwise, it may ask for completion information.</li>
          <li><strong>Reopen Request:</strong> return a completed request to active work.</li>
          <li><strong>Delete Request:</strong> permanently remove an active request. Deleting is different from completing it, so use carefully.</li>
        </ul>
        <p>Log service time before clearing a request whenever possible so the service history reflects the work performed.</p>
      </>
    ),
  },
  {
    title: 'Log technician hours',
    content: (
      <ol>
        <li>Open the request and select <strong>Log Hours</strong>.</li>
        <li>Enter the hours worked in quarter-hour increments.</li>
        <li>Select the technician.</li>
        <li>Confirm the date and time the work was performed.</li>
        <li>Add service notes if useful, then save.</li>
        <li>Create a separate entry for each work session.</li>
      </ol>
    ),
  },
  {
    title: 'Manage piano records and service history',
    content: (
      <>
        <h3>Find, add, or edit a piano</h3>
        <ul>
          <li>Open <strong>Pianos</strong> and search by make, model, serial number, or location.</li>
          <li>Select a piano record to open its detail page and service history.</li>
          <li>Select <strong>Add Piano</strong> to create a record. Make, model, and serial number are required; location is optional.</li>
          <li>Edit a record from the piano list or use <strong>Edit piano record</strong> on its detail page.</li>
          <li><strong>Delete piano</strong> removes the piano record. Confirm the record should be removed before proceeding.</li>
        </ul>
        <h3>Filter a piano’s history</h3>
        <p>The piano detail page shows the piano information, active requests, and completed/closed requests. Use <strong>Filters</strong> to narrow history by status, service type, submitted-date range, and completed-date range. Clear filters or choose <strong>All requests</strong> to return to the full history.</p>
        <p>Use <strong>← Back to Pianos</strong> to return to the piano list.</p>
      </>
    ),
  },
  {
    title: 'Manage technicians',
    content: (
      <>
        <p>Open <strong>Technicians</strong> to maintain the list used when logging time.</p>
        <ul>
          <li>To add a technician, enter their name and email and select <strong>Add Technician</strong>.</li>
          <li>Select <strong>Deactivate</strong> to remove a technician from the active selection list.</li>
        </ul>
        <p>Deactivation preserves historical time entries. Only active technicians appear as choices when logging time.</p>
      </>
    ),
  },
  {
    title: 'Settings: due dates and locations',
    content: (
      <>
        <h3>Default due date</h3>
        <p>Under <strong>Settings → Service Request Defaults</strong>, enter a whole number of days (0 or greater) and select <strong>Save Default Due Date</strong>. For example, 14 means a request submitted without a due date is due 14 days after submission; 0 means the submission date. This setting also supplies an effective due date for older requests without one.</p>
        <h3>Locations</h3>
        <p>Locations appear in the piano record location dropdown.</p>
        <ul>
          <li><strong>Add Location</strong> creates a location.</li>
          <li><strong>Edit</strong> renames it and updates piano records using that location.</li>
          <li><strong>Delete</strong> removes a location only when it is not in use. If service requests reference it, the app disables it instead to preserve history.</li>
          <li><strong>Enable</strong> reactivates a disabled location.</li>
        </ul>
      </>
    ),
  },
  {
    title: 'Good recordkeeping practices',
    content: (
      <ul>
        <li>Search for the piano and check its active requests before submitting another request.</li>
        <li>Use notes to describe the problem, work performed, and useful follow-up.</li>
        <li>Log hours against the correct technician and work date.</li>
        <li>Clear a request only when work is complete; reopen it if more work is needed.</li>
        <li>Prefer deactivating technicians and disabling in-use locations over erasing historical records.</li>
      </ul>
    ),
  },
];

export default function HelpPage() {
  return (
    <main className="app help-page">
      <header className="page-header">
        <h1>Help</h1>
        <p>How to use Piano Service Tickets.</p>
      </header>

      <div className="help-intro">
        <p>Use this guide for common tasks, from submitting service requests to maintaining piano records and settings. Select a topic below to expand its instructions.</p>
      </div>

      <div className="help-sections">
        {sections.map((section, index) => (
          <details className="help-section" key={section.title} open={index === 0}>
            <summary>{section.title}</summary>
            <div className="help-section-content">{section.content}</div>
          </details>
        ))}
      </div>

      <p className="help-footer">Tip: check a piano’s active requests before creating a new one to avoid duplicate work.</p>
    </main>
  );
}
