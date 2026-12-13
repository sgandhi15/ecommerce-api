/** Reason phrases for the status codes the demo's outcomes end with. */
const REASONS: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  204: 'No Content',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  500: 'Internal Server Error',
};

export const statusText = (code: number) => `${code} ${REASONS[code] ?? ''}`.trim();

/** Two-digit step numbers, like callouts on a drawing: 1 -> "01". */
export const nn = (n: number) => String(n).padStart(2, '0');
