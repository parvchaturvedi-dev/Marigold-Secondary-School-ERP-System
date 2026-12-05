const previewForm = document.querySelector('#preview-form');
const preview = document.querySelector('#preview');
const executePanel = document.querySelector('#execute-panel');
const migrateButton = document.querySelector('#migrate');
const resetButton = document.querySelector('#reset');
let targetName = '';

const showError = (error) => {
  preview.className = 'result error';
  preview.textContent = error.message;
};

const requestJson = async (url, options) => {
  const response = await fetch(url, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Request failed.');
  return payload;
};

previewForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = previewForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  executePanel.classList.add('hidden');
  preview.className = 'result';
  preview.textContent = 'Connecting and counting rows in both databases…';
  try {
    const payload = await requestJson('/api/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sourceUrl: previewForm.elements.sourceUrl.value,
        targetUrl: previewForm.elements.targetUrl.value,
      }),
    });
    targetName = payload.target.database;
    const { source, target, counts } = payload;
    preview.className = 'result success';
    preview.textContent =
      `From ${source.host}:${source.port}/${source.database} (PostgreSQL ${source.version}): ` +
      `${counts.source.tableCount} tables, ${counts.source.rowCount} rows. ` +
      `To ${target.host}:${target.port}/${target.database} (PostgreSQL ${target.version}): ` +
      `${counts.target.tableCount} tables, ${counts.target.rowCount} rows. ` +
      'Validation passed; no changes made yet.';
    previewForm.reset();
    executePanel.classList.remove('hidden');
  } catch (error) {
    showError(error);
  } finally {
    submit.disabled = false;
  }
});

migrateButton.addEventListener('click', async () => {
  migrateButton.disabled = true;
  preview.className = 'result';
  preview.textContent = 'Starting. Keep this page open while backups and verification run…';
  try {
    await requestJson('/api/migrate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        confirmation: document.querySelector('#confirm-name').value,
        maintenanceConfirmation: document.querySelector('#confirm-maintenance').value,
      }),
    });
    let finished = false;
    while (!finished) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const { status } = await requestJson('/api/status');
      preview.textContent = `${status.phase}: ${status.message || 'Working…'}`;
      if (!status.running) {
        finished = true;
        preview.className = status.phase === 'Complete' ? 'result success' : 'result error';
        preview.textContent = `${status.phase}: ${status.message || 'Migration stopped.'}` +
          (status.backupDirectory ? `\nBackups: ${status.backupDirectory}` : '') +
          (status.counts ? `\nVerified ${status.counts.tableCount} tables and ${status.counts.rowCount} rows.` : '');
        executePanel.classList.add('hidden');
      }
    }
  } catch (error) {
    showError(error);
  } finally {
    migrateButton.disabled = false;
  }
});

resetButton.addEventListener('click', async () => {
  try {
    await requestJson('/api/reset', { method: 'POST' });
    previewForm.reset();
    document.querySelector('#confirm-name').value = '';
    document.querySelector('#confirm-maintenance').value = '';
    executePanel.classList.add('hidden');
    preview.className = 'result';
    preview.textContent = 'In-memory database URLs cleared.';
    targetName = '';
  } catch (error) {
    showError(error);
  }
});

document.querySelector('#confirm-name').addEventListener('input', (event) => {
  migrateButton.disabled =
    event.target.value !== targetName ||
    document.querySelector('#confirm-maintenance').value !== 'I HAVE STOPPED LOCAL AND SERVER WRITES';
});
document.querySelector('#confirm-maintenance').addEventListener('input', (event) => {
  migrateButton.disabled =
    event.target.value !== 'I HAVE STOPPED LOCAL AND SERVER WRITES' ||
    document.querySelector('#confirm-name').value !== targetName;
});

requestJson('/api/target').then(({ target }) => {
  if (!target) {
    preview.className = 'result error';
    preview.textContent = 'Inspect the destination on page 1 first.';
    previewForm.querySelector('button[type="submit"]').disabled = true;
  }
}).catch(showError);
