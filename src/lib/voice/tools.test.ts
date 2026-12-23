import { describe, expect, it } from 'vitest';
import { buildVoiceTools } from './tools';

describe('buildVoiceTools', () => {
  const options = {
    baseUrl: 'https://crm.example.com',
    apiKey: 'wacrm_live_test',
  };
  const tools = buildVoiceTools(options) as Array<Record<string, any>>;
  const byName = (name: string) => tools.find((t) => t.name === name)!;

  it('creates a custom tool for every agent capability', () => {
    for (const name of [
      'consultar_disponibilidad',
      'agendar_cita',
      'consultar_citas',
      'reagendar_cita',
      'cancelar_cita',
      'tomar_recado',
      'buscar_conocimiento',
    ]) {
      const tool = byName(name);
      expect(tool, name).toBeTruthy();
      expect(tool.type).toBe('custom');
      expect(tool.method).toBe('POST');
      expect(tool.url.startsWith('https://crm.example.com/api/v1/')).toBe(true);
      expect(tool.headers.Authorization).toBe('Bearer wacrm_live_test');
    }
  });

  it('maps the availability response offer_id into a dynamic variable', () => {
    const tool = byName('consultar_disponibilidad');
    expect(tool.response_variables).toEqual({
      agenda_offer_id: 'data.offer_id',
    });
  });

  it('pins the booking and reschedule tools to the offered slot id', () => {
    const book = byName('agendar_cita');
    const reschedule = byName('reagendar_cita');
    expect(book.parameters.properties.offer_id.const).toBe('{{agenda_offer_id}}');
    expect(reschedule.parameters.properties.offer_id.const).toBe('{{agenda_offer_id}}');
    expect(book.parameters.properties.starts_at).toBeTruthy();
    expect(book.parameters.properties.name).toBeTruthy();
  });

  it('cancels and reschedules by appointment id', () => {
    for (const name of ['reagendar_cita', 'cancelar_cita']) {
      const tool = byName(name);
      expect(tool.parameters.required).toContain('appointment_id');
      expect(tool.parameters.properties.appointment_id.type).toBe('string');
    }
  });

  it('requires a confirmed phone and rejects the literal dynamic placeholder', () => {
    for (const name of ['agendar_cita', 'consultar_citas', 'reagendar_cita', 'cancelar_cita', 'tomar_recado']) {
      const description = byName(name).parameters.properties.phone.description;
      expect(description).toMatch(/confirm/i);
      expect(description).toMatch(/dígito/i);
      expect(description).toContain('{{user_number}}');
    }
  });

  it('includes an end-call tool and no transfer tool by default', () => {
    const end = byName('finalizar_llamada');
    expect(end.type).toBe('end_call');
    expect(byName('derivar_a_humano')).toBeFalsy();
  });

  it('adds the transfer tool only when a reception number is given', () => {
    const withTransfer = buildVoiceTools({
      ...options,
      transferNumber: '+529991234567',
    }) as Array<Record<string, any>>;
    const transfer = withTransfer.find((t) => t.name === 'derivar_a_humano')!;
    expect(transfer).toBeTruthy();
    expect(transfer.type).toBe('transfer_call');
    expect(transfer.transfer_destination.number).toBe('+529991234567');
    expect(transfer.transfer_option.type).toBe('cold_transfer');
  });
});
