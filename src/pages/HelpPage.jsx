import '../styles/HelpPage.css';

const sections = [
  {
    title: 'Sign in and navigate',
    content: (
      <>
        <p>Open Piano Service Tickets and choose <strong>Continue with Google</strong>. Sign in with your verified company Google account ending in <code>@msteinert.com</code>. If sign-in fails, confirm that you selected the correct account and that your browser allows the sign-in pop-up.</p>
        <ul>
          <li><strong>Service Requests:</strong> review, filter, submit, update, and complete work requests.</li>
          <li><strong>Gazelle Pianos:</strong> find active piano records imported from Gazelle, open their details, and work with requests linked to those pianos.</li>
          <li><strong>Piano Records:</strong> manage piano records maintained directly in the ticketing system.</li>
          <li><strong>Technicians:</strong> manage the technician list used for work logs and email notifications.</li>
          <li><strong>Settings:</strong> configure service types, locations, due-date defaults, and other request options.</li>
          <li><strong>Help:</strong> return to this guide.</li>
        </ul>
        <p>On a phone, tap the menu icon to open navigation.</p>
      </>
    ),
  },
  {
    title: 'Find and organize service requests',
    content: (
      <>
        <p>The Service Requests page opens in <strong>Sort by Due Date</strong> view. Active requests appear separately from completed and closed requests.</p>
        <ul>
          <li>In due-date view, requests are ordered by due date, then piano serial number.</li>
          <li>Choose <strong>Group by Piano</strong> to organize requests under each piano instead.</li>
          <li>Use the filters to narrow requests by service type, location, make, or model. Choose the all-items option to clear an individual filter.</li>
          <li>Select a request summary to expand its details and available actions. On mobile, use the compact request summary.</li>
          <li>When a request has no saved due date, the app can calculate an effective due date using the default interval in Settings.</li>
        </ul>
        <p>Use the active and completed/closed sections to distinguish work that still needs attention from requests that have already been handled.</p>
      </>
    ),
  },
  {
    title: 'Submit a service request',
    content: (
      <>
        <ol>
          <li>Open <strong>Gazelle Pianos</strong> or <strong>Piano Records</strong> and select the relevant piano.</li>
          <li>On the piano detail page, choose <strong>New request</strong>.</li>
          <li>Choose the appropriate service type, due date, and priority. Priority <strong>1</strong> is highest and <strong>5</strong> is lowest.</li>
          <li>Add notes that explain the problem, requested work, or other useful context.</li>
          <li>Select <strong>Request confirmation email</strong> if the person submitting the request should receive a confirmation.</li>
          <li>Choose <strong>Submit Service Request</strong> and wait for the save operation to finish.</li>
        </ol>
        <h3>Adding to an existing request</h3>
        <p>If a matching active request already exists, the app may let you choose <strong>Add to Existing Request</strong>. Use this to add relevant notes or due-date information to the existing work rather than duplicating it. At least a note or due date is needed for an update.</p>
        <h3>Service types that can trigger multiple requests</h3>
        <p>Some service types are configured to create a set of related requests. Common examples include:</p>
        <ul>
          <li><strong>Newly Unboxed:</strong> Initial Tuning and Initial Prep.</li>
          <li><strong>Newly Received:</strong> Initial Tuning, Initial Prep, and Initial Case Prep.</li>
          <li><strong>Sold Piano:</strong> Sold Tuning, Sold Prep, and Sold Case Prep.</li>
        </ul>
        <p>The exact combinations are controlled by the service-type settings. If matching active requests already exist, the app can add information to those requests instead of creating another set. For <strong>Other</strong>, provide a description when prompted.</p>
      </>
    ),
  },
  {
    title: 'Edit, clear, reopen, or delete a request',
    content: (
      <>
        <p>Expand a request to see its details and available actions.</p>
        <ul>
          <li><strong>Edit Request:</strong> update request information such as service type, due date, priority, notes, or confirmation-email preference.</li>
          <li><strong>Log Hours:</strong> add a work session to the request.</li>
          <li><strong>Clear Request:</strong> mark the request complete. If hours have already been logged, the app can use the existing work log; otherwise, it may ask for completion details.</li>
          <li><strong>Reopen Request:</strong> return a completed request to active work if more attention is needed.</li>
          <li><strong>Delete Request:</strong> permanently remove an active request. Deleting is not the same as completing a request, so use this carefully.</li>
        </ul>
        <p>Wait for the action to finish and read any status or error message before navigating away. Whenever possible, record the work performed and hours before clearing the request. When you complete a request linked to a Gazelle piano, the app automatically updates that piano's <strong>Date Last Tuned</strong> and adds the service-history notes in Gazelle.</p>
      </>
    ),
  },
  {
    title: 'Log technician hours and copy timesheet details',
    content: (
      <>
        <ol>
          <li>Open the request and choose <strong>Log Hours</strong>.</li>
          <li>Enter the hours worked in quarter-hour increments.</li>
          <li>Select the technician and confirm the date the work was performed.</li>
          <li>Add a description of the work performed or resolution, then save the entry.</li>
          <li>Create a separate entry for each work session so dates, technicians, and work notes remain accurate.</li>
        </ol>
        <h3>Copy an entry for a spreadsheet</h3>
        <p>Use the small copy button beside a logged-hours entry to copy its timesheet details. The copied entry can be pasted directly into a timesheet spreadsheet, with each value placed in a separate cell. The copied fields are the work date (MM/DD), the app's location name, and the piano model/serial number; hours are not included in this copy shortcut.</p>
        <p>Choose the app location, not the Gazelle client name, when recording or checking location details for a timesheet.</p>
      </>
    ),
  },
  {
    title: 'Find Gazelle pianos, refresh data, and review request history',
    content: (
      <>
        <h3>Search and filter pianos</h3>
        <ul>
          <li>Open <strong>Gazelle Pianos</strong> and search by piano make, model, serial number, or client/location.</li>
          <li>Use the location, make, and model filters to narrow the list.</li>
          <li>Use <strong>Next service due</strong> or <strong>Last tuned</strong> to sort by date. Click the same sort option again to reverse the order; click again to clear sorting.</li>
          <li>The list shows active Gazelle piano records associated with active locations that are linked to a Gazelle client.</li>
        </ul>
        <h3>Refresh Gazelle data</h3>
        <p>Choose <strong>Refresh Gazelle Data</strong> to request an updated piano cache from Gazelle. The page shows the last successful refresh when available. Existing cached records remain available while a refresh is running. If the list is empty or a piano is missing, check the location-to-client links in Settings and refresh again.</p>
        <h3>Use a piano's detail page</h3>
        <p>Select a piano to open its detail page. You can review its information, see active and completed/closed requests, submit new requests, and log work. Use the filters to narrow the request history by status, service type, submitted-date range, and completed-date range. Clear the filters or choose <strong>All requests</strong> to see the full history.</p>
        <p>Use <strong>← Back to Gazelle Pianos</strong> to return to the list. Gazelle piano records originate in Gazelle; this app's piano list is not the place to create a missing Gazelle piano.</p>
        <p><strong>Can't find a piano?</strong> Contact <a href="mailto:service@msteinert.com">service@msteinert.com</a> or any Service Team member to confirm that the record exists and is linked to the correct client/location.</p>
      </>
    ),
  },
  {
    title: 'Manage technicians and email notifications',
    content: (
      <>
        <p>Open <strong>Technicians</strong> to maintain the list used for time entries and request notifications.</p>
        <ul>
          <li>Add a technician with their name and email address.</li>
          <li>Use <strong>Deactivate</strong> to remove a technician from active selection lists without erasing historical work logs.</li>
          <li>Where available, enable the technician option to receive emails whenever a request is created or cleared.</li>
        </ul>
        <p>Only active technicians are available for new time entries. Deactivation preserves past entries and their attribution.</p>
        <h3>Request emails</h3>
        <p>The person submitting a request can opt into a confirmation email using <strong>Request confirmation email</strong>. Technician notifications depend on the technician's email-notification setting and a valid email address. If an email does not arrive, verify the relevant checkbox and email address; also check spam or junk folders.</p>
      </>
    ),
  },
  {
    title: 'Settings: service types, locations, and due dates',
    content: (
      <>
        <h3>Service types</h3>
        <p>In <strong>Settings</strong>, each service type is managed independently. Use <strong>New Service Type</strong> to add one, or use that row's <strong>Edit</strong> or <strong>Remove</strong> action to change an existing type. Save changes in the individual form.</p>
        <ul>
          <li>Set the service type's display name.</li>
          <li>Assign the type to the appropriate team or work category, such as technician, case, or other work, where those options are available.</li>
          <li>Mark whether the type counts as a tuning service when applicable.</li>
          <li>Enable the multiple-request trigger option and select the request types it should create when one intake type needs to generate several work items.</li>
        </ul>
        <p>These settings control the options shown on request forms and how configured intake types generate work.</p>
        <h3>Locations and Gazelle client links</h3>
        <p>Locations are the app's locations used in piano records and timesheet details. A location can also be linked to a Gazelle client so that the correct Gazelle pianos appear under that location.</p>
        <ul>
          <li>Add a location to create a new app location.</li>
          <li>Edit a location to change its name or its associated Gazelle client. The client picker can be searched by typing.</li>
          <li>Keep the location active and its Gazelle client link correct for the location's pianos to appear in Gazelle Pianos.</li>
          <li>Delete a location only when it is not in use. If records depend on it, the app may disable it instead to preserve history.</li>
          <li>Use <strong>Enable</strong> to reactivate a disabled location.</li>
        </ul>
        <h3>Default due date</h3>
        <p>Under <strong>Service Request Defaults</strong>, set the default number of days (0 or greater) and save it. For example, 14 means a request without a specified due date is due 14 days after submission; 0 means the submission date. This default can also supply an effective due date for older requests that have no saved due date.</p>
      </>
    ),
  },
  {
    title: 'Piano Records and recordkeeping tips',
    content: (
      <>
        <p><strong>Piano Records</strong> is for piano records maintained directly in the ticketing system. Search the list, choose <strong>Add Piano</strong> to create a record, or select an existing piano to open its detail page. Enter make, model, and serial number when creating or editing a record; location is optional where the form allows it.</p>
        <ul>
          <li>Search for a piano and review its active requests before creating another request.</li>
          <li>Use clear notes for the requested work, the issue found, the resolution, and any follow-up.</li>
          <li>Record hours against the correct technician and work date.</li>
          <li>Clear requests only when the work is complete; reopen them if more work is required.</li>
          <li>Prefer deactivating technicians and disabling in-use locations over removing historical context.</li>
        </ul>
      </>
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
        <p>Use this guide for common tasks, including managing service requests, logging work, finding Gazelle pianos, configuring service types, and maintaining settings. Select a topic below to expand its instructions.</p>
      </div>

      <div className="help-sections">
        {sections.map((section, index) => (
          <details className="help-section" key={section.title} open={index === 0}>
            <summary>{section.title}</summary>
            <div className="help-section-content">{section.content}</div>
          </details>
        ))}
      </div>

      <p className="help-footer">Tip: check a piano's active requests before creating a new one, and keep work notes and time entries up to date.</p>
    </main>
  );
}
