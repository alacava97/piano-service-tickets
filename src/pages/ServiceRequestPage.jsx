import { useEffect, useState } from 'react';
import TicketForm from '../components/TicketForm';
import { getPianos } from '../services/pianos';
import {
  addTicketUpdate,
  createTickets,
  getOpenTicketsForPiano,
} from '../services/tickets';
import { getServiceRequestSettings } from '../services/settings';

export default function ServiceRequestPage() {
  const [pianos, setPianos] = useState([]);
  const [openTickets, setOpenTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [defaultDueDays, setDefaultDueDays] = useState(14);

  useEffect(() => {
    Promise.all([getPianos(), getServiceRequestSettings()])
      .then(([loadedPianos, settings]) => {
        setPianos(loadedPianos);

        if (
          Number.isInteger(Number(settings.defaultDueDays)) &&
          Number(settings.defaultDueDays) >= 0
        ) {
          setDefaultDueDays(Number(settings.defaultDueDays));
        }
      })
      .catch((requestError) => {
        setError(requestError.message || 'Unable to load service request data.');
      })
      .finally(() => setLoading(false));
  }, []);

  const [selectedPianoId, setSelectedPianoId] = useState('');

  useEffect(() => {
    if (!selectedPianoId) {
      setOpenTickets([]);
      return;
    }

    getOpenTicketsForPiano(selectedPianoId)
      .then(setOpenTickets)
      .catch((requestError) => setError(requestError.message || 'Unable to check existing service requests.'));
  }, [selectedPianoId]);

  async function submitRequest(form, context) {
    setError('');
    setSuccess(false);
    setSubmitting(true);

    try {
      if (context.existingTicket) {
        await addTicketUpdate(context.existingTicket.id, {
          dueDate: form.dueDate || '',
          note: form.notes.trim(),
        });
        setOpenTickets((current) => current);
        setSuccess('Service request submitted successfully.');
        return true;
      }

      const date = new Date();
      date.setDate(date.getDate() + context.defaultDueDays);
      const defaultDueDate = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-');

      const newRequests = await createTickets({
        pianoId: form.pianoId,
        serviceTypes: context.generatedTypes.length ? context.generatedTypes : [form.serviceType],
        dueDate: form.dueDate || defaultDueDate,
        priority: form.priority,
        notes: form.notes.trim(),
        requestConfirmationEmail: form.requestConfirmationEmail,
      });

      setOpenTickets((current) => [...current, ...newRequests]);
      setSuccess('Service request submitted successfully.');
      return true;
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

      <TicketForm
        pianos={pianos}
        loading={loading}
        mode="create"
        existingTickets={openTickets}
        defaultDueDays={defaultDueDays}
        error={error}
        success={success ? 'Service request submitted successfully.' : ''}
        saving={submitting}
        onSubmit={submitRequest}
        onPianoChange={setSelectedPianoId}
      />
    </main>
  );
}
