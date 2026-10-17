# Piano Service Tickets — User Guide

This guide explains the day-to-day use of the Piano Service Tickets app. It is written for staff using the deployed app, not for developers maintaining the code.

## 1. Sign in

1. Open the Piano Service Tickets website.
2. Select **Continue with Google**.
3. Sign in with your verified company Google account ending in `@msteinert.com`.

Access is restricted to authorized company accounts. If sign-in fails, make sure you selected the correct Google account and allow the sign-in pop-up in your browser.

## 2. Navigate the app

Use the navigation menu to open:

- **Service Requests** — review, filter, update, complete, and log work against requests.
- **Pianos** — search piano records, add records, edit records, and open an individual piano's service history.
- **Technicians** — add or deactivate technicians used when logging service time.
- **Settings** — manage locations and the default due-date interval.

On a phone, open the navigation menu using the menu icon.

## 3. Work with service requests

### View requests

The Service Requests page opens in **Sort by Due Date** view.

- **Active requests** are work that still needs attention.
- **Completed & closed requests** are shown separately below active work.
- In due-date view, requests are ordered by due date, then by piano serial number. Requests without an explicit due date use the default interval from Settings when a submission date is available.
- Use the view controls to switch to **Group by Piano** when you want to see requests arranged under each piano.
- Use the filters to narrow the list by service category, location, make, or model. Choose the all-items option to remove a filter.

In due-date view, click a request's summary bar to expand its details. On mobile, the summary is compact; tap it to open the request.

### Submit a new request

You can start from the Service Requests page or from a piano's detail/history page.

1. Select the relevant piano. On a piano history page, the piano is already selected.
2. Select a **Service type**.
3. Set a due date if needed. If left blank, the app calculates one using **Settings → Service Request Defaults**.
4. Choose a priority from 1 (highest) to 5.
5. Add notes describing the work or issue.
6. Leave **Request confirmation email** selected if a confirmation email is wanted.
7. Select **Submit Service Request**.

The submitter is taken from the signed-in account. When the app detects an existing active request for the same piano and service, it may offer **Add to Existing Request** instead. Use that to add a note and/or an additional due date to the existing request rather than creating a duplicate. At least a note or a due date must be provided.

### Service types that create multiple requests

Some service types create a predefined set of requests:

- **Newly Unboxed** creates **Initial Tuning** and **Initial Prep**.
- **Newly Received** creates **Initial Tuning**, **Initial Prep**, and **Initial Case Prep**.
- **Sold Piano** creates **Sold Tuning**, **Sold Prep**, and **Sold Case Prep**.

If matching active generated requests already exist for that piano, the app adds the new information to those requests instead of creating a second set. Check the existing requests and add notes or due-date information as appropriate.

For **Other**, enter a description in the additional service-type field.

### Open request details and take action

Expand a request to see its details and available actions. Depending on the request's status, you can:

- **Edit Request** — change the request's details, such as service type, due date, priority, notes, or confirmation-email preference.
- **Log Hours** — record work performed.
- **Clear Request** — mark the request as completed. If no time has been logged, the app asks for completion information; if time is already logged, it can complete the request using the existing log.
- **Reopen Request** — return a completed request to active work.
- **Delete Request** — permanently remove an active request. Use carefully; deleting is different from clearing/completing it.

Completed requests can be reopened. Active requests expose the edit, log, clear, and delete actions; completed requests expose the reopen action.

### Log service time

1. Open the request and select **Log Hours**.
2. Enter the number of hours worked (in quarter-hour increments).
3. Select the technician.
4. Confirm the date and time the work was performed.
5. Add service notes if useful.
6. Save the entry.

The request's time log shows technician, hours, date/time, and any service notes, plus a total of logged hours. Add separate entries for separate work sessions.

### Clear / complete a request

Select **Clear Request** and provide the requested completion information if prompted. The request moves from Active to Completed/closed. Log time before clearing when possible so the service history includes the work performed. If the request already has a time entry, the app can use the existing time log when clearing.

## 4. Piano records and service history

### Find a piano

1. Open **Pianos**.
2. Search by make, model, serial number, or location.
3. Select a piano record to open its detail page.

### Add or edit a piano

- Select **Add Piano**, enter the make, model, and serial number, optionally select a location, and save.
- To edit a record, use its edit control on the Piano Records page.
- On an individual piano page, use **Edit piano record** to update the piano details.
- On an individual piano page, **Delete piano** deletes the piano record. Confirm that the record should be removed before proceeding.

Make, model, and serial number are required when adding a piano. Choose locations from the configured list; manage that list in Settings.

### Use the piano's service history

The piano detail page shows the piano record and its service requests, with active requests first and completed/closed requests separated below. Use **New request** to start a request for that piano.

Use the **Filters** section to narrow the history by request status, service type, submitted-date range, and completed-date range. Date filters affect the requests shown; clear them or choose **All requests** to return to the full history. Use **← Back to Pianos** to return to the piano list.

## 5. Technicians

Open **Technicians** to maintain the list used by the time-entry form.

- To add a technician, enter their name and email and select **Add Technician**.
- To remove a technician from the active selection list, select **Deactivate**. This deactivates the technician rather than deleting their historical time entries.

Only active technicians appear as choices when logging time.

## 6. Settings: locations and default due dates

### Default due date

In **Settings → Service Request Defaults**, enter a whole number of days (0 or greater) and select **Save Default Due Date**.

For example, 14 means a request submitted without a specified due date is due 14 days after submission. A value of 0 means the submission date. This setting is used for new requests without a due date and for displaying an effective due date on older requests that have no explicit due date.

### Locations

Locations appear in the location dropdown on piano records.

- **Add Location** creates a location.
- **Edit** renames a location. Existing piano records using that location are updated to the new name.
- **Delete** removes a location only when it is not in use. If service requests already reference it, the app disables the location instead to preserve historical records.
- **Enable** reactivates a disabled location.

## 7. Common problems

- **Can't sign in:** use a verified `@msteinert.com` Google account and allow pop-ups.
- **Piano or request list does not load:** refresh the page and check that you are online. If the issue persists, report the exact error message to the app administrator; do not repeatedly submit the same request.
- **No matching requests appear:** clear the filters and check whether the request is under Active or Completed/closed.
- **A request already exists:** use **Add to Existing Request** to attach the new note or due-date information to the existing active request.
- **A technician is missing from the time-entry dropdown:** ask an administrator to add or reactivate the technician.
- **A location is missing:** check Settings to see whether it is disabled, and enable it if appropriate.

## 8. Good recordkeeping practices

- Search for the piano and check its active requests before submitting another request.
- Use notes to describe the problem, work performed, and any useful follow-up.
- Log hours against the correct technician and work date.
- Clear a request only when the work is complete; reopen it if more work is required.
- Prefer deactivating technicians and disabling in-use locations over trying to erase historical records.
