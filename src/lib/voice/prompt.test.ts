import { describe, expect, it } from 'vitest';
import { buildGreeting, buildVoicePrompt } from './prompt';

describe('buildGreeting', () => {
  it('introduces the assistant and discloses the recording', () => {
    const greeting = buildGreeting({
      clinicName: 'Clínica Demo',
      agentName: 'Sofía',
    });
    expect(greeting).toContain('Sofía');
    expect(greeting).toContain('Clínica Demo');
    expect(greeting.toLowerCase()).toContain('grabada');
  });
});

describe('buildVoicePrompt', () => {
  const prompt = buildVoicePrompt({
    clinicName: 'Clínica Demo',
    agentName: 'Sofía',
    timezone: 'America/Mexico_City',
    transferEnabled: false,
  });

  it('names the clinic and the assistant', () => {
    expect(prompt).toContain('Clínica Demo');
    expect(prompt).toContain('Sofía');
  });

  it('lists every tool the agent can use', () => {
    for (const tool of [
      'consultar_disponibilidad',
      'agendar_cita',
      'consultar_citas',
      'reagendar_cita',
      'cancelar_cita',
      'tomar_recado',
      'buscar_conocimiento',
      'finalizar_llamada',
    ]) {
      expect(prompt).toContain(tool);
    }
  });

  it('keeps the medical safety rules', () => {
    expect(prompt).toMatch(/no diagnostiques/i);
    expect(prompt).toMatch(/medicamentos/i);
    expect(prompt).toMatch(/emergencia/i);
  });

  it('tells the agent how to use the business time zone', () => {
    expect(prompt).toContain('America/Mexico_City');
  });

  it('without a transfer number, asks for a recado instead of promising a transfer', () => {
    expect(prompt).toMatch(/recado/i);
    expect(prompt).not.toMatch(/derivar_cita|transferir_llamada/);
  });

  it('requires digit-by-digit confirmation before using a dictated phone', () => {
    expect(prompt).toMatch(/dígito por dígito/i);
    expect(prompt).toMatch(/confirmación explícita/i);
    expect(prompt).toMatch(/Nunca envíes el texto literal/i);
  });

  it('mentions the transfer tool only when it is enabled', () => {
    const withTransfer = buildVoicePrompt({
      clinicName: 'Clínica Demo',
      agentName: 'Sofía',
      timezone: 'America/Mexico_City',
      transferEnabled: true,
    });
    expect(withTransfer).toContain('derivar_a_humano');
  });
});
