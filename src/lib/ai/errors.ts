// Errores de la IA con un mensaje pensado para mostrarle a la persona (en español).

/** Error con un mensaje apto para mostrar tal cual en un aviso. */
export class UserFacingError extends Error {
  override name = 'UserFacingError';
}

/** Texto para el aviso: el mensaje propio si es apto para mostrar, si no el genérico. */
export function userMessage(e: unknown, fallback = 'Algo salió mal. Probá de nuevo.'): string {
  return e instanceof UserFacingError && e.message ? e.message : fallback;
}
