const form = document.getElementById('form');
const status = document.getElementById('status');
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = 'Sending…';
  try {
    const res = await fetch('/api/public/deletion-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The request could not be sent. Please try again.');
    form.reset();
    status.textContent = 'Your request is in. We will contact you.';
  } catch (error) {
    status.textContent = error.message;
  }
});
