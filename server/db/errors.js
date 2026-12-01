// Error de aplicación con código HTTP y mensaje en español (seguro de mostrar al usuario)
export class AppError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    Object.assign(this, extra);
  }
}
