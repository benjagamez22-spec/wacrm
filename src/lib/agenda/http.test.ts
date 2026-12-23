import { describe, expect, it } from 'vitest';
import { callerPhoneFromCall, unwrapToolRequest } from './http';

describe('unwrapToolRequest', () => {
  it('unwraps a Retell custom-function request', () => {
    const result = unwrapToolRequest({
      name: 'agendar_cita',
      call: { call_id: 'call-1', from_number: '+525512345678' },
      args: { starts_at: '2026-12-30T15:00:00.000Z' },
    });
    expect(result.args).toEqual({ starts_at: '2026-12-30T15:00:00.000Z' });
    expect(result.call?.call_id).toBe('call-1');
    expect(result.fromRetell).toBe(true);
  });

  it('leaves a flat API body untouched', () => {
    const result = unwrapToolRequest({ date: '2026-12-30' });
    expect(result.args).toEqual({ date: '2026-12-30' });
    expect(result.call).toBeNull();
    expect(result.fromRetell).toBe(false);
  });

  it('does not unwrap an arbitrary object that merely has an args key', () => {
    const body = { args: { date: '2026-12-30' } };
    expect(unwrapToolRequest(body).args).toBe(body);
  });
});

describe('callerPhoneFromCall', () => {
  it('prefers the real caller number', () => {
    expect(
      callerPhoneFromCall({
        from_number: '+525512345678',
        retell_llm_dynamic_variables: { user_number: '+525599999999' },
      })
    ).toBe('+525512345678');
  });

  it('falls back to the dynamic variable and then to metadata', () => {
    expect(
      callerPhoneFromCall({
        retell_llm_dynamic_variables: { user_number: '+525512345679' },
        metadata: { phone: '+525512340000' },
      })
    ).toBe('+525512345679');
    expect(callerPhoneFromCall({ metadata: { phone: '+525512340000' } })).toBe(
      '+525512340000'
    );
  });

  it('ignores unresolved dynamic variables and invalid numbers', () => {
    expect(
      callerPhoneFromCall({
        retell_llm_dynamic_variables: { user_number: '{{user_number}}' },
      })
    ).toBeNull();
    expect(callerPhoneFromCall({ from_number: 'no-es-numero' })).toBeNull();
  });

  it('returns null when there is no call context', () => {
    expect(callerPhoneFromCall(null)).toBeNull();
  });
});
