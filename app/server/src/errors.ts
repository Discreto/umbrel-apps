/** An error whose message is meant for the person using the app; everything else becomes a generic 500 (A10-2). */
export class HttpError extends Error { constructor(public status: 400 | 404 | 409 | 413 | 429 | 502 | 503, message: string) { super(message); } }
export const bad = (msg: string) => new HttpError(400, msg);
