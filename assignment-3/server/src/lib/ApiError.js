// One error type for every problem the API reports on purpose.
// The error handler turns it into { ok: false, error: { code, message, fields? } }.
export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}
