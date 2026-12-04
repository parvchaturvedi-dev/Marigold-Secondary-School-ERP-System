import express from 'express';
import { requireRole } from '../middleware/auth.js';
import { getMaintenanceMode, setMaintenanceMode } from '../middleware/maintenanceMode.js';

const router = express.Router();

router.get(
  '/',
  requireRole('admin', 'clerk', 'teacher', 'student'),
  async (_request, response) => {
    response.json({ enabled: await getMaintenanceMode() });
  }
);

router.put('/', requireRole('admin'), async (request, response) => {
  if (typeof request.body?.enabled !== 'boolean') {
    response.status(400).json({ message: 'The enabled field must be a boolean.' });
    return;
  }

  response.json({ enabled: await setMaintenanceMode(request.body.enabled) });
});

export default router;
