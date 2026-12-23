import { UserFacingError, userMessage } from './errors';

describe('userMessage', () => {
  it('muestra solo los mensajes pensados para la persona', () => {
    expect(userMessage(new UserFacingError('Sin conexión'), 'Falló')).toBe('Sin conexión');
    expect(userMessage(new Error("Failed to execute 'getImageData'"), 'Falló')).toBe('Falló');
    expect(userMessage('cualquier cosa', 'Falló')).toBe('Falló');
    expect(userMessage(new UserFacingError(''), 'Falló')).toBe('Falló');
  });
});
