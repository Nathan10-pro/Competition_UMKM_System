export function errorHandler(err, req, res, next) {
  console.error('[error]', err);

  // Zod validation error
  if (err.name === 'ZodError') {
    return res.status(400).json({
      error: 'Validasi gagal',
      details: err.issues.map((e) => ({
        path: e.path.join('.'),
        message: e.message,
      })),
    });
  }

  // Custom AppError
  if (err.status) {
    return res.status(err.status).json({ error: err.message });
  }

  // Default
  res.status(500).json({
    error: process.env.NODE_ENV === 'production' ? 'Terjadi kesalahan internal' : err.message,
  });
}

export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.name = 'AppError';
  }
}
