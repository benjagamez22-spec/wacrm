// ============================================================
// Retell post-call analysis settings.
//
// The default Retell call summary came back in English for Spanish calls.
// We ask Retell's own post-call analysis to write the summary in Spanish
// instead of translating after the webhook (no extra provider call/cost).
// ============================================================

export const SPANISH_CALL_SUMMARY_PROMPT =
  'Resume la llamada en español de México, en 2 a 4 frases, para el personal del consultorio: motivo de la llamada, resultado (cita agendada, reagendada, cancelada, recado o consulta informativa) y siguiente paso. Si hubo cita, incluye fecha, hora y servicio. No menciones herramientas, proveedores ni nombres internos.';

export interface RetellPostCallAnalysisPreset {
  type: 'system-presets';
  name: 'call_summary';
  description: string;
  required: boolean;
}

export function buildPostCallAnalysisData(): RetellPostCallAnalysisPreset[] {
  return [
    {
      type: 'system-presets',
      name: 'call_summary',
      description: SPANISH_CALL_SUMMARY_PROMPT,
      required: true,
    },
  ];
}
