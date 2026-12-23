// Pure transcript helpers for the Retell call webhook.

export type TranscriptRole = 'user' | 'agent';

export interface TranscriptTurn {
  role: TranscriptRole;
  content: string;
}

function roleOf(value: unknown): TranscriptRole | null {
  if (typeof value !== 'string') return null;
  const role = value.trim().toLowerCase();
  if (role === 'user') return 'user';
  if (role === 'agent' || role === 'assistant' || role === 'ai') return 'agent';
  return null;
}

export function transcriptTurnsFromRetellCall(
  call: Record<string, unknown>
): TranscriptTurn[] {
  const turns: TranscriptTurn[] = [];

  const objectTurns = call.transcript_object;
  if (Array.isArray(objectTurns)) {
    for (const item of objectTurns) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const role = roleOf(record.role);
      const content = typeof record.content === 'string' ? record.content.trim() : '';
      if (role && content) turns.push({ role, content });
    }
  }
  if (turns.length > 0) return turns;

  // Fallback for payloads that only carry the plain transcript:
  // "Agent: ...\nUser: ...".
  const plain = call.transcript;
  if (typeof plain === 'string') {
    for (const line of plain.split(/\r?\n/)) {
      const match = /^\s*(Agent|Assistant|AI|User)\s*:\s*(.*)$/i.exec(line);
      if (!match) continue;
      const role = roleOf(match[1]);
      const content = match[2].trim();
      if (role && content) turns.push({ role, content });
    }
  }
  return turns;
}
