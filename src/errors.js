export class AppError extends Error {
  constructor(status, code, message, details = {}) {
    super(message); this.status = status; this.code = code; this.details = details;
  }
}
export const bad = message => new AppError(400, 'VALIDACION', message);
export const missing = message => new AppError(404, 'NO_ENCONTRADO', message);
export const conflict = message => new AppError(409, 'CONFLICTO', message);
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof AppError) return res.status(err.status).json({error: {codigo: err.code, mensaje: err.message}, ...err.details});
  if (err.type === 'entity.parse.failed') return res.status(400).json({error: {codigo: 'JSON_INVALIDO', mensaje: 'JSON inválido'}});
  if (err.type === 'entity.too.large') return res.status(413).json({error: {codigo: 'TAMANO_EXCESIVO', mensaje: 'Solicitud demasiado grande'}});
  if (err.code === '23505') return res.status(409).json({error: {codigo: 'DUPLICADO', mensaje: 'El registro ya existe'}});
  return res.status(503).json({error: {codigo: 'SERVICIO_NO_DISPONIBLE', mensaje: 'No fue posible completar la operación'}});
}
