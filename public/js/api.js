let csrf = '';
let onSignedOut = () => {};
export const setCsrf = value => { csrf = value || ''; };
export const whenSignedOut = handler => { onSignedOut = handler; };

export async function api(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-TVMS': '1', 'X-CSRF-Token': csrf },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error('Cannot reach the server. Check that it is running.');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/auth/login') onSignedOut(data.error);
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: response.status });
  return data;
}
