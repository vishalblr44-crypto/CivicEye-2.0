import SystemEvent from '../models/SystemEvent.js';

export async function recordSystemEvent(event) {
  try {
    return await SystemEvent.create(event);
  } catch {
    console.error('Unable to persist technical system event.');
    return null;
  }
}

export function captureFailedRequests(req, res, next) {
  res.once('finish', () => {
    if (res.statusCode < 400) return;
    void recordSystemEvent({
      category: 'request',
      event: res.statusCode >= 500 ? 'api.request.error' : 'api.request.rejected',
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      errorType: res.locals.technicalError || '',
      severity: res.statusCode >= 500 ? 'error' : 'warning'
    });
  });
  next();
}
