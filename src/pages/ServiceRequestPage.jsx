import { useEffect, useState } from 'react';
import { addDoc, collection, doc, getDoc, getDocs, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { serviceTypes } from '../constants/serviceTypes';
import PianoSearch from '../components/PianoSearch';

const emptyForm = {
  pianoId: '',
  serviceType: '',
  otherServiceType: '',
  dueDate: '',
  priority: '5',
  notes: '',
  requestConfirmationEmail: true,
};

const generatedRequestTypes = {
  'Newly Unboxed': ['Initial Tuning', 'Initial Prep'],
  'Newly Received': ['Initial Tuning', 'Initial Prep', 'Initial Case Prep'],
};

function loadPianoRecords(setPianos, setError, setLoading) {
  getDocs(collection(db, 'pianos'))
    .then((snapshot) => setPianos(snapshot.docs.map((document) => ({ id: document.id, ...document.data() }))))
    .catch((requestError) => setError(requestError.message || 'Unable to load piano records.'))
    .finally(() => setLoading(false));
}

export default function ServiceRequestPage() {
  const [pianos, setPianos] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [defaultDueDays, setDefaultDueDays] = useState(14);

  useEffect(() => {
    loadPianoRecords(setPianos, setError, setLoading);
    getDoc(doc(db, 'settings', 'serviceRequests'))
      .then((snapshot) => {
        if (snapshot.exists() && Number.isInteger(Number(snapshot.data().defaultDueDays)) && Number(snapshot.data().defaultDueDays) >= 0) {
          setDefaultDueDays(Number(snapshot.data().defaultDueDays));
        }
      })
      .catch((requestError) => setError(requestError.message || 'Unable to load service request settings.'));
    getDocs(collection(db, 'serviceRequests'))
      .then((snapshot) => setRequests(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))))
      .catch((requestError) => setError(requestError.message || 'Unable to load existing service requests.'));
  }, []);

  const generatedTypes = generatedRequestTypes[form.serviceType] || [];
  const existingRequest = requests.find(
    (request) => request.status === 'open' && request.pianoId === form.pianoId && request.serviceType === form.serviceType
  );
  const existingGeneratedRequest = form.serviceType in generatedRequestTypes
    ? requests.find(
        (request) =>
          request.status === 'open' &&
          request.pianoId === form.pianoId &&
          generatedTypes.includes(request.serviceType)
      )
    : null;
  const hasExistingRequest = Boolean(existingRequest || existingGeneratedRequest);

  function updateField(event) {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
    setSuccess(false);
  }

  async function submitRequest(event) {
    event.preventDefault();
    setError('');
    setSuccess(false);

    if (!form.pianoId || !form.serviceType) {
      setError('Please select a piano and service type.');
      return;
    }

    if (hasExistingRequest) {
      if (!form.dueDate && !form.notes.trim()) {
        setError('Please provide an additional due date, a note, or both.');
        return;
      }

      if (existingGeneratedRequest) {
        setError(`An active ${form.serviceType.toLowerCase()} request has already created the initial service requests for this piano. Please add information to the existing requests from the Active Requests page.`);
        return;
      }
    }

    if (!hasExistingRequest && form.serviceType === 'Other' && !form.otherServiceType.trim()) {
      setError('Please specify the service type.');
      return;
    }

    setSubmitting(true);
    try {
      const dueDate = form.dueDate || (() => {
        const date = new Date();
        date.setDate(date.getDate() + defaultDueDays);
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      })();

      if (existingRequest) {
        await addDoc(collection(db, 'serviceRequests', existingRequest.id, 'updates'), {
          dueDate: form.dueDate || '',
          note: form.notes.trim(),
          createdAt: serverTimestamp(),
        });
        setForm(emptyForm);
        setSuccess(true);
        return;
      }

      const requestTypes = generatedTypes.length ? generatedTypes : [form.serviceType];
      const requestRefs = requestTypes.map(() => doc(collection(db, 'serviceRequests')));
      const lockRefs = requestTypes.map((serviceType) =>
        doc(db, 'activeServiceRequests', `${form.pianoId}__${serviceType}`)
      );

      await runTransaction(db, async (transaction) => {
        const lockSnapshots = await Promise.all(lockRefs.map((lockRef) => transaction.get(lockRef)));
        if (lockSnapshots.some((lockSnapshot) => lockSnapshot.exists())) {
          throw new Error('An active initial service request already exists for this piano. Please add a note or additional due date to the existing request instead.');
        }

        requestTypes.forEach((serviceType, index) => {
          const requestRef = requestRefs[index];
          const lockRef = lockRefs[index];

          transaction.set(requestRef, {
            pianoId: form.pianoId,
            serviceType,
            otherServiceType: '',
            dueDate,
            priority: Number(form.priority),
            notes: form.notes.trim(),
            requestConfirmationEmail: form.requestConfirmationEmail,
            status: 'open',
            createdAt: serverTimestamp(),
          });

          transaction.set(lockRef, {
            requestId: requestRef.id,
            pianoId: form.pianoId,
            serviceType,
            createdAt: serverTimestamp(),
          });
        });
      });

      setRequests((current) => [
        ...current,
        ...requestTypes.map((serviceType, index) => ({
          id: requestRefs[index].id,
          pianoId: form.pianoId,
          serviceType,
          status: 'open',
        })),
      ]);
      setForm(emptyForm);
      setSuccess(true);
    } catch (requestError) {
      setError(requestError.message || 'Unable to submit the service request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="app">
      <header className="page-header">
        <h1>Service Request</h1>
        <p>Submit a service request for a piano.</p>
      </header>

      <form className="service-request-form" onSubmit={submitRequest}>
        <div className="form-field">
          <label>Piano</label>
          {loading ? (
            <p>Loading pianos...</p>
          ) : (
            <PianoSearch
              pianos={pianos}
              value={form.pianoId}
              onChange={(pianoId) => setForm((current) => ({ ...current, pianoId }))}
            />
          )}
        </div>

        <div className="form-field">
          <label htmlFor="serviceType">Service type</label>
          <select id="serviceType" name="serviceType" value={form.serviceType} onChange={updateField}>
            <option value="">Select a service type</option>
            {serviceTypes.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
        </div>

        {form.serviceType === 'Other' && (
          <div className="form-field">
            <label htmlFor="otherServiceType">Other service type</label>
            <input
              id="otherServiceType"
              name="otherServiceType"
              value={form.otherServiceType}
              onChange={updateField}
              placeholder="Enter service type"
            />
          </div>
        )}

        <div className="form-row">
          <div className="form-field">
            <label htmlFor="dueDate">{hasExistingRequest ? 'Additional due date' : 'Due date'}</label>
            <input id="dueDate" name="dueDate" type="date" value={form.dueDate} onChange={updateField} />
          </div>
          <div className="form-field">
            {!hasExistingRequest && <label htmlFor="priority">Priority (1–5)</label>}
            {!hasExistingRequest && <select id="priority" name="priority" value={form.priority} onChange={updateField}>
              {[1, 2, 3, 4, 5].map((priority) => (
                <option key={priority} value={priority}>{priority}</option>
              ))}
            </select>}
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="notes">{hasExistingRequest ? 'Additional note' : 'Notes / description'}</label>
          <textarea
            id="notes"
            name="notes"
            rows="6"
            value={form.notes}
            onChange={updateField}
            placeholder={hasExistingRequest ? 'Add information to the existing service request.' : 'Describe the service needed.'}
          />
        </div>

        {!hasExistingRequest && (
          <label className="checkbox-field">
            <input
              name="requestConfirmationEmail"
              type="checkbox"
              checked={form.requestConfirmationEmail}
              onChange={updateField}
            />
            <span>Request confirmation email</span>
          </label>
        )}

        {hasExistingRequest && !success && !existingGeneratedRequest && (
          <p className="form-notice">An active {form.serviceType.toLowerCase()} request already exists for this piano. You can add a note or additional due date without changing the existing request.</p>
        )}
        {error && <p className="error">{error}</p>}
        {success && <p className="success">Service request submitted successfully.</p>}

        <button className="submit-button" type="submit" disabled={submitting}>
          {submitting ? 'Submitting...' : hasExistingRequest ? 'Add to Existing Request' : 'Submit Service Request'}
        </button>
      </form>
    </main>
  );
}
