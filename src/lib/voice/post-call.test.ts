import { describe, expect, it } from 'vitest';
import {
  SPANISH_CALL_SUMMARY_PROMPT,
  buildPostCallAnalysisData,
} from './post-call';

describe('post-call analysis', () => {
  it('asks Retell for the call summary in Spanish', () => {
    const data = buildPostCallAnalysisData();

    expect(data).toEqual([
      {
        type: 'system-presets',
        name: 'call_summary',
        description: SPANISH_CALL_SUMMARY_PROMPT,
        required: true,
      },
    ]);
    expect(SPANISH_CALL_SUMMARY_PROMPT).toContain('español de México');
  });

  it('keeps internal tool and provider names out of the summary prompt', () => {
    expect(SPANISH_CALL_SUMMARY_PROMPT).not.toMatch(
      /retell|wacrm|supabase|openai|anthropic|meta/i,
    );
  });
});
