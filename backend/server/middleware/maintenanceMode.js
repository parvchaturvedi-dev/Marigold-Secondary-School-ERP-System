import ModuleState from '../models/ModuleState.js';

const MAINTENANCE_NAMESPACE = 'admin-maintenance-mode';
const CACHE_TTL_MS = 1000;

let cachedValue = null;
let cacheExpiresAt = 0;
let cacheRevision = 0;
let pendingRead = null;

export const isMaintenanceRestrictedRole = (role) =>
  ['teacher', 'clerk', 'student'].includes(role);

export const isMaintenanceStatusRequest = (request) =>
  request.method === 'GET' &&
  request.path.replace(/\/+$/, '') === '/maintenance-mode';

export const getMaintenanceMode = async () => {
  if (cachedValue !== null && Date.now() < cacheExpiresAt) return cachedValue;
  if (pendingRead) return pendingRead;

  const revision = cacheRevision;
  let request;
  request = ModuleState.findOne({ namespace: MAINTENANCE_NAMESPACE })
    .select('value')
    .lean()
    .then((record) => {
      const enabled = record?.value === true;
      if (cacheRevision === revision) {
        cachedValue = enabled;
        cacheExpiresAt = Date.now() + CACHE_TTL_MS;
        return enabled;
      }
      return cachedValue === true;
    })
    .finally(() => {
      if (pendingRead === request) pendingRead = null;
    });
  pendingRead = request;
  return request;
};

export const setMaintenanceMode = async (enabled) => {
  await ModuleState.findOneAndUpdate(
    { namespace: MAINTENANCE_NAMESPACE },
    { value: enabled },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  cacheRevision += 1;
  cachedValue = enabled;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  pendingRead = null;
  return enabled;
};

export const maintenanceModeGuard = async (request, response, next) => {
  if (
    isMaintenanceStatusRequest(request) ||
    !isMaintenanceRestrictedRole(request.auth?.role)
  ) {
    next();
    return;
  }

  if (await getMaintenanceMode()) {
    response.status(503).json({
      code: 'MAINTENANCE_MODE',
      message: 'The portal is temporarily unavailable while maintenance is in progress.',
    });
    return;
  }

  next();
};
