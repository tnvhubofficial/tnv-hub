import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { getToken } from './session.js';

export const choices = poll => poll.feedback ? [...poll.options, 'Others'] : poll.options;
export const accessLabel = poll => poll.access === 'open' ? 'Open to All' : 'Registered Volunteers Only';
export const pollRequest = (path, method, body) => api(path, { method, body, token: getToken() });
export const pollEndpoint = (eventId, admin = false) =>
  (admin ? '/api/admin/events/' : '/api/events/') + encodeURIComponent(eventId) + '/polls';
export const eventPollLink = eventId => '/events/' + encodeURIComponent(eventId) + '#polls';

export function usePolls(path) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const result = await pollRequest(path, 'GET');
    if (result.ok) setData(result.data);
    else setError(result.data?.error || 'Unable to load polls. Try again.');
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { data, error, load };
}
