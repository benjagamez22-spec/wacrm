// ============================================================
// Retell custom-function definitions for the wacrm agenda + KB.
//
// They call the wacrm public API (v1) with an account-scoped key. The
// public endpoints accept both a flat body and Retell's default
// { name, call, args } wrapper, so the agent can rely on call metadata
// (from_number) instead of trusting the model with the caller's phone.
// ============================================================

export interface VoiceToolsOptions {
  baseUrl: string;
  apiKey: string;
  transferNumber?: string | null;
}

type JsonSchemaProperty = {
  type: string;
  description?: string;
  const?: string;
  enum?: string[];
};

type ToolParameters = {
  type: 'object';
  properties: Record<string, JsonSchemaProperty>;
  required: string[];
};

type CustomTool = {
  type: 'custom';
  name: string;
  description: string;
  url: string;
  method: 'POST';
  headers: { Authorization: string };
  parameters: ToolParameters;
  response_variables?: Record<string, string>;
  speak_during_execution?: boolean;
  execution_message_description?: string;
  execution_message_type?: 'prompt' | 'static_text';
  timeout_ms?: number;
};

type NativeTool = {
  type: string;
  name: string;
  description?: string;
  [key: string]: unknown;
};

export type VoiceTool = CustomTool | NativeTool;

export function buildVoiceTools(options: VoiceToolsOptions): VoiceTool[] {
  const base = options.baseUrl.replace(/\/$/, '');
  const authorization = `Bearer ${options.apiKey}`;
  const phoneProperty: JsonSchemaProperty = {
    type: 'string',
    description:
      'Solo si el sistema no te dio el número de quien llama (por ejemplo, una llamada web). Si lo pides, repítelo dígito por dígito y espera a que la persona lo confirme antes de enviarlo. Nunca envíes un valor con llaves como "{{user_number}}" ni inventes dígitos.',
  };

  const custom = (
    name: string,
    description: string,
    path: string,
    properties: Record<string, JsonSchemaProperty>,
    required: string[],
    extra: Partial<CustomTool> = {}
  ): CustomTool => ({
    type: 'custom',
    name,
    description,
    url: `${base}${path}`,
    method: 'POST',
    headers: { Authorization: authorization },
    parameters: {
      type: 'object',
      properties,
      required,
    },
    timeout_ms: 15_000,
    ...extra,
  });

  const tools: VoiceTool[] = [
    custom(
      'consultar_disponibilidad',
      'Consulta los horarios libres reales del consultorio. Devuelve un offer_id (válido 30 minutos) y una lista de slots con starts_at, date y time. Úsala siempre antes de agendar o reagendar; nunca inventes horarios. Si no sabes la fecha, llámala sin date.',
      '/api/v1/agenda/availability',
      {
        date: {
          type: 'string',
          description:
            'Fecha que pidió la persona, en formato YYYY-MM-DD, hora local del consultorio. Omítela para ver los próximos 7 días.',
        },
        service: {
          type: 'string',
          description:
            'Servicio solicitado (por ejemplo "Consulta"). Omítelo si no estás seguro.',
        },
        preferred_time: {
          type: 'string',
          description:
            'Hora preferida en formato HH:MM (24 horas), por ejemplo 16:00.',
        },
        limit: {
          type: 'number',
          description: 'Número máximo de horarios a devolver (1 a 50).',
        },
      },
      [],
      {
        response_variables: { agenda_offer_id: 'data.offer_id' },
        speak_during_execution: true,
        execution_message_description:
          'Un momento, voy a revisar la agenda del consultorio.',
        execution_message_type: 'static_text',
      }
    ),
    custom(
      'agendar_cita',
      'Agenda una cita en un horario que la persona eligió de los devueltos por consultar_disponibilidad. Copia starts_at EXACTAMENTE como viene en el slot elegido (formato ISO, sin cambiar la zona horaria). El sistema usa automáticamente el offer_id de la última consulta de disponibilidad; no lo pases.',
      '/api/v1/agenda/appointments',
      {
        offer_id: { type: 'string', const: '{{agenda_offer_id}}' },
        starts_at: {
          type: 'string',
          description:
            'El valor starts_at EXACTO del horario que eligió la persona. No lo conviertas ni lo reescribas.',
        },
        name: {
          type: 'string',
          description: 'Nombre completo de la persona que agenda.',
        },
        notes: {
          type: 'string',
          description: 'Motivo de la consulta si la persona lo mencionó.',
        },
        phone: phoneProperty,
      },
      ['starts_at', 'name'],
      {
        response_variables: { agenda_cita_id: 'data.id' },
        speak_during_execution: true,
        execution_message_description: 'Un momento, voy a confirmar tu cita.',
        execution_message_type: 'static_text',
      }
    ),
    custom(
      'consultar_citas',
      'Lista las próximas citas activas de quien llama. Úsala antes de reagendar o cancelar para obtener el appointment_id correcto.',
      '/api/v1/agenda/appointments/lookup',
      { phone: phoneProperty },
      [],
      {
        speak_during_execution: true,
        execution_message_description:
          'Un momento, voy a revisar tus citas.',
        execution_message_type: 'static_text',
      }
    ),
    custom(
      'reagendar_cita',
      'Mueve una cita existente a un horario nuevo que se le ofreció a la persona con consultar_disponibilidad. Pasa el appointment_id, el starts_at EXACTO del nuevo horario y no pases offer_id (el sistema usa el último offer_id).',
      '/api/v1/agenda/appointments/reschedule',
      {
        offer_id: { type: 'string', const: '{{agenda_offer_id}}' },
        appointment_id: {
          type: 'string',
          description:
            'El id de la cita actual, tal como lo devolvió consultar_citas.',
        },
        starts_at: {
          type: 'string',
          description:
            'El starts_at EXACTO del nuevo horario elegido. No lo reescribas.',
        },
        phone: phoneProperty,
      },
      ['appointment_id', 'starts_at'],
      {
        speak_during_execution: true,
        execution_message_description:
          'Un momento, voy a mover tu cita.',
        execution_message_type: 'static_text',
      }
    ),
    custom(
      'cancelar_cita',
      'Cancela una cita activa de quien llama. Pide el appointment_id a consultar_citas y confirma con la persona antes de llamar esta herramienta.',
      '/api/v1/agenda/appointments/cancel',
      {
        appointment_id: {
          type: 'string',
          description: 'El id de la cita que se va a cancelar.',
        },
        phone: phoneProperty,
      },
      ['appointment_id'],
      {
        speak_during_execution: true,
        execution_message_description: 'Un momento, voy a cancelar tu cita.',
        execution_message_type: 'static_text',
      }
    ),
    custom(
      'tomar_recado',
      'Guarda un recado para que alguien del consultorio devuelva la llamada. Úsala cuando la persona pida que la contacten, cuando no haya horarios o cuando pida hablar con una persona y no haya transferencia.',
      '/api/v1/agenda/messages',
      {
        text: {
          type: 'string',
          description:
            'El recado en palabras de la persona: motivo, qué necesita y cualquier detalle útil.',
        },
        name: {
          type: 'string',
          description: 'Nombre de quien llama.',
        },
        phone: phoneProperty,
      },
      ['text'],
      {
        speak_during_execution: false,
      }
    ),
    custom(
      'buscar_conocimiento',
      'Busca información en la base de conocimiento del consultorio (horarios, ubicación, servicios, indicaciones generales). Responde solo con lo que devuelva esta herramienta.',
      '/api/v1/knowledge/search',
      {
        query: {
          type: 'string',
          description: 'La pregunta o tema que se quiere consultar.',
        },
        limit: {
          type: 'number',
          description: 'Número máximo de resultados (1 a 10).',
        },
      },
      ['query'],
      {
        speak_during_execution: true,
        execution_message_description:
          'Un momento, voy a revisar esa información.',
        execution_message_type: 'static_text',
      }
    ),
    {
      type: 'end_call',
      name: 'finalizar_llamada',
      description:
        'Cuelga la llamada cuando la persona se despide y ya no necesita nada más.',
    },
  ];

  if (options.transferNumber) {
    tools.push({
      type: 'transfer_call',
      name: 'derivar_a_humano',
      description:
        'Pasa la llamada a recepción para que la atienda una persona. Úsala cuando la persona pida hablar con alguien del consultorio.',
      transfer_destination: {
        type: 'predefined',
        number: options.transferNumber,
      },
      transfer_option: { type: 'cold_transfer' },
      speak_during_execution: true,
      execution_message_description: 'Te paso con recepción, un momento.',
      execution_message_type: 'static_text',
    });
  }

  return tools;
}
