const form = document.querySelector('#target-form');
const result = document.querySelector('#result');
const next = document.querySelector('#next');
const reset = document.querySelector('#reset');
const submit = form.querySelector('button[type="submit"]');

const displayError = (error) => {
  result.className = 'result error';
  result.textContent = error.message;
};

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  submit.disabled = true;
  result.className = 'result';
  result.textContent = 'Connecting to the destination…';
  next.classList.add('hidden');
  try {
    const response = await fetch('/api/target', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: form.elements.targetUrl.value }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not inspect destination.');
    const { host, port, database, version } = payload.target;
    result.className = 'result success';
    result.textContent = `Connected: ${host}:${port}/${database} · PostgreSQL ${version}. No changes made.`;
    form.reset();
    next.classList.remove('hidden');
  } catch (error) {
    displayError(error);
  } finally {
    submit.disabled = false;
  }
});

reset.addEventListener('click', async () => {
  try {
    const response = await fetch('/api/reset', { method: 'POST' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not clear the session.');
    form.reset();
    next.classList.add('hidden');
    result.className = 'result';
    result.textContent = 'In-memory database URLs cleared.';
  } catch (error) {
    displayError(error);
  }
});
