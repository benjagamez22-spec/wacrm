import { describe, expect, it } from 'vitest';
import { transcriptTurnsFromRetellCall } from './transcript';

describe('transcriptTurnsFromRetellCall', () => {
  it('reads turns from transcript_object', () => {
    const turns = transcriptTurnsFromRetellCall({
      transcript_object: [
        { role: 'agent', content: 'Hola, soy Sofía.' },
        { role: 'user', content: 'Quiero una cita.' },
        { role: 'agent', content: 'Claro.' },
      ],
    });
    expect(turns).toEqual([
      { role: 'agent', content: 'Hola, soy Sofía.' },
      { role: 'user', content: 'Quiero una cita.' },
      { role: 'agent', content: 'Claro.' },
    ]);
  });

  it('falls back to parsing the plain transcript text', () => {
    const turns = transcriptTurnsFromRetellCall({
      transcript: 'Agent: Hola.\nUser: Buenas tardes.\nAgent: ¿En qué te ayudo?',
    });
    expect(turns).toEqual([
      { role: 'agent', content: 'Hola.' },
      { role: 'user', content: 'Buenas tardes.' },
      { role: 'agent', content: '¿En qué te ayudo?' },
    ]);
  });

  it('drops empty turns and unknown roles', () => {
    const turns = transcriptTurnsFromRetellCall({
      transcript_object: [
        { role: 'agent', content: '' },
        { role: 'tool', content: 'x' },
        { role: 'user', content: 'Sí.' },
      ],
    });
    expect(turns).toEqual([{ role: 'user', content: 'Sí.' }]);
  });

  it('returns an empty list when there is no transcript', () => {
    expect(transcriptTurnsFromRetellCall({})).toEqual([]);
  });
});
